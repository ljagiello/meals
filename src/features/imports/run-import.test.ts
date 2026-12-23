// @vitest-environment node
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { StockDraft } from "@/domain/drafts";
import type { Database } from "@/lib/supabase/database.types";
import type { TaskId } from "./ai/ai-task";
import { answers } from "./ai/mock-model";
import { NewImport } from "./new-import";
import { readBody } from "./request-body";
import { runImport } from "./run-import";
import { SAMPLE_ANSWERS } from "./samples";
import type { World } from "./world";

vi.mock("server-only", () => ({}));

const [sampleItem] = StockDraft.parse(SAMPLE_ANSWERS["stock-scan"]).items;
const NUL = "\0";
const HALF = "\ud83c";

/** What was written to the import. Like Postgres it refuses a NUL and half an emoji, and `refuse` stands for any other reason. */
function database(refuse: (row: Record<string, unknown>) => boolean) {
  const written: Record<string, unknown>[] = [];
  const db = createClient<Database>("http://database.test", "key", {
    auth: { persistSession: false },
    global: {
      fetch: async (_, init) => {
        if (init?.method !== "PATCH") return Response.json([]);
        const json = String(init.body);
        const row: Record<string, unknown> = JSON.parse(json);
        if (/\\u0000|\\ud[89a-f]/i.test(json) || refuse(row))
          return Response.json({ code: "22P05" }, { status: 400 });
        written.push(row);
        return new Response(null, { status: 204 });
      },
    },
  });
  return { db, written };
}
const claim = (source: "link" | "ai") => ({
  id: crypto.randomUUID(),
  kind: "recipe",
  source_type: source,
  source_url: source === "link" ? "https://recipe.test/soup" : null,
  source_text: source === "ai" ? "soup" : null,
  photo_ids: [],
  product_id: null,
  high_protein: false,
  started_at: new Date().toISOString(),
});
const world = (over: Partial<World>): World => ({
  ai: () => null,
  loadPage: async () => ({ ok: false, code: "blocked" }),
  searchWeb: async () => ({ ok: true, hits: [] }),
  lookUp: async () => null,
  ...over,
});
const page = (over: Record<string, unknown>) =>
  world({
    loadPage: async () => ({
      ok: true,
      html: `<script type="application/ld+json">${JSON.stringify({
        "@type": "Recipe",
        name: "Soup",
        recipeIngredient: ["1 onion"],
        recipeInstructions: "Cook.",
        ...over,
      })}</script>`,
    }),
  });
const model = (task: TaskId, over: Record<string, unknown>) =>
  world({
    ai: () => ({
      first: answers([
        JSON.stringify({ ...Object(SAMPLE_ANSWERS[task]), ...over }),
      ]),
      second: null,
    }),
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("letters that the database does not take", () => {
  test.each<[string, "link" | "ai", World]>([
    ["NUL in a line", "link", page({ recipeIngredient: [`1 on${NUL}ion`] })],
    ["half an emoji in the title", "link", page({ name: `Soup ${HALF}` })],
    [
      "an emoji where the title is cut",
      "link",
      page({ name: `${"a".repeat(159)}🍲 soup` }),
    ],
    [
      "an emoji where a step is cut",
      "link",
      page({ recipeInstructions: `${"a".repeat(1999)}🍲 cook` }),
    ],
    [
      "an emoji where the short title is cut",
      "ai",
      model("recipe-generate", { shortTitle: `${"a".repeat(39)}🍲` }),
    ],
    [
      "NUL in a step of the model",
      "ai",
      model("recipe-generate", {
        steps: [{ title: "x", text: `co${NUL}ok`, minutes: null }],
      }),
    ],
  ])("%s", async (_, source, outside) => {
    const { db, written } = database(() => false);
    await runImport(claim(source), db, outside);
    expect(written.map((row) => row.status)).toEqual(["ready"]);
  });
  test("a request is cleaned before it is stored", async () => {
    const body = await readBody(
      new Request("http://app.test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from: "text",
          id: crypto.randomUUID(),
          text: `1 on${NUL}ion ${HALF}`,
          url: null,
        }),
      }),
      NewImport,
    );
    expect(body).toMatchObject({ text: "1 onion \ufffd" });
  });
});

describe("a draft that cannot be stored", () => {
  test("ends as failed, so that nobody waits", async () => {
    const { db, written } = database((row) => row.status === "ready");
    await runImport(claim("link"), db, page({}));
    expect(written).toEqual([{ status: "failed", error_code: "unknown" }]);
  });
  test("one that the phone could not open is not called ready", async () => {
    const { db, written } = database(() => false);
    const nonsense = {
      code: "1",
      name: "Yogurt",
      brand: "",
      kcal: 90_000,
      protein: 1,
      carbs: 1,
      fat: 1,
      fiber: null,
    };
    await runImport(
      { ...claim("ai"), kind: "stock", source_type: "photo" },
      db,
      {
        ...model("stock-scan", {
          items: [
            {
              ...sampleItem,
              name: "flumpkin",
              barcode: "0099482476472",
            },
          ],
        }),
        lookUp: async () => nonsense,
      },
    );
    expect(written).toEqual([{ status: "failed", error_code: "bad_output" }]);
  });
  test("a database that is gone does not throw", async () => {
    const { db } = database(() => true);
    await expect(
      runImport(claim("link"), db, page({})),
    ).resolves.toBeUndefined();
  });
});
