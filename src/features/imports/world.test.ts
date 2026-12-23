// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Home, type ImportRow, readImport } from "./read-import";
import { samplesAreOn } from "./sample-switch";
import { theWorld } from "./world";

vi.mock("server-only", () => ({}));

const LOCAL = "http://127.0.0.1:54321";

describe("the sample switch", () => {
  test("only on the local stack, and only when asked for", () => {
    expect(samplesAreOn({ MEALS_SAMPLE_AI: "1" }, LOCAL)).toBe(true);
    for (const [env, url] of [
      [{}, LOCAL],
      [{ MEALS_SAMPLE_AI: "" }, LOCAL],
      [{ MEALS_SAMPLE_AI: "true" }, LOCAL],
      [{ MEALS_SAMPLE_AI: "1", VERCEL: "1" }, LOCAL],
      [{ MEALS_SAMPLE_AI: "1", VERCEL: "" }, LOCAL],
      [{ MEALS_SAMPLE_AI: "1" }, "https://abcdefgh.supabase.co"],
      [{ MEALS_SAMPLE_AI: "1" }, "http://127.0.0.1:54321.evil.example"],
      [{ MEALS_SAMPLE_AI: "1" }, "https://127.0.0.1:54321"],
      [{ MEALS_SAMPLE_AI: "1" }, ""],
    ] as const)
      expect(samplesAreOn(env, url), JSON.stringify([env, url])).toBe(false);
  });
  test("the app itself ignores it with any other database", () => {
    vi.stubEnv("MEALS_SAMPLE_AI", "1");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    // vitest.config.ts sets another Supabase address, like a deployed app has one.
    expect(theWorld().ai("read-recipe")).toBeNull();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("no key and no switch", () => {
  const quiet = () => {
    for (const name of ["AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN"])
      vi.stubEnv(name, "");
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("MEALS_SAMPLE_AI", undefined);
    const fetch = vi.fn(() => Promise.reject(new Error("No network here")));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };
  const home: Home = {
    foods: async () => ({
      foods: [],
      aliases: new Map(),
      usedBarcodes: new Set(),
    }),
    photos: async (ids) =>
      ids.map(() => ({ bytes: new Uint8Array([1]), mediaType: "image/jpeg" })),
    wish: async (row) => ({
      text: row.source_text ?? "",
      servings: 3,
      highProteinG: null,
      avoid: [],
      atHome: [],
    }),
  };
  const row = (over: Partial<ImportRow>): ImportRow => ({
    id: crypto.randomUUID(),
    kind: "recipe",
    source_type: "photo",
    source_url: null,
    source_text: null,
    photo_ids: [],
    product_id: null,
    high_protein: false,
    ...over,
  });
  const read = (over: Partial<ImportRow>, world = theWorld()) =>
    readImport(row(over), home, world, Date.now() + 60_000);

  test.each([
    ["photo of a recipe", { photo_ids: [crypto.randomUUID()] }],
    ["pasted text", { source_type: "text", source_text: "Soup\n1 onion" }],
    ["written by AI", { source_type: "ai", source_text: "soup" }],
    ["label", { kind: "product", photo_ids: [crypto.randomUUID()] }],
    ["photo of food", { kind: "stock", photo_ids: [crypto.randomUUID()] }],
  ])("%s: a plain code, and nothing is sent anywhere", async (_name, over) => {
    const fetch = quiet();
    expect(await read(over)).toEqual({ ok: false, code: "config" });
    expect(fetch).not.toHaveBeenCalled();
  });
  test("search too", async () => {
    const fetch = quiet();
    expect(await theWorld().searchWeb("soup")).toEqual({
      ok: false,
      code: "config",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
  test("a link with recipe data still works: code reads the lines", async () => {
    quiet();
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Rice",
      recipeIngredient: ["200 g rice", "some stock"],
    })}</script>`;
    const result = await read(
      { source_type: "link", source_url: "https://www.example.com/rice" },
      { ...theWorld(), loadPage: async () => ({ ok: true, html }) },
    );
    if (!result.ok || result.draft.type !== "recipe")
      throw new Error(JSON.stringify(result));
    const [recipe] = result.draft.recipes;
    expect(
      recipe?.parts.flatMap((p) => p.lines.map((l) => [l.name, l.question])),
    ).toEqual([
      ["rice", "none"],
      ["some stock", "line"],
    ]);
  });
  test("a page with next to no text counts as refused", async () => {
    quiet();
    const world = {
      ...theWorld(),
      loadPage: async () => ({
        ok: true as const,
        html: "<p>Allow cookies</p>",
      }),
    };
    expect(
      await read(
        { source_type: "link", source_url: "https://www.example.com/x" },
        world,
      ),
    ).toEqual({ ok: false, code: "blocked" });
  });
});
