// @vitest-environment node
// What the app may open when the sample switch is on: pasted links are read for real, everything else stays a sample.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { sampleText } from "./messages";
import { type Home, type ImportRow, readImport } from "./read-import";
import { samplesOn } from "./samples-on";
import { theWorld } from "./world";

vi.mock("server-only", () => ({}));
const { database, fetchText } = vi.hoisted(() => ({
  database: { url: "" },
  fetchText: vi.fn(),
}));
vi.mock("@/lib/env", () => ({
  get supabaseUrl() {
    return database.url;
  },
  supabaseKey: "none",
}));
// The real guard stays in place; only an answer from the network is replaced.
vi.mock("guarded-fetch", async (original) => {
  const real = await original<typeof import("guarded-fetch")>();
  fetchText.mockImplementation(real.guardedFetchText);
  return { ...real, guardedFetchText: fetchText };
});

const LOCAL = "http://127.0.0.1:54321";
const SAMPLE = "https://recipe.test/chicken-fajitas";
const PAGE = "https://www.example.com/rice";
const html = `<script type="application/ld+json">${JSON.stringify({
  "@type": "Recipe",
  name: "Rice",
  recipeYield: "2",
  recipeIngredient: ["200 g rice", "some stock"],
  recipeInstructions: ["Cook the rice."],
})}</script>`;

const home: Home = {
  foods: async () => ({
    foods: [],
    aliases: new Map(),
    usedBarcodes: new Set(),
  }),
  photos: async () => [],
  wish: async () => {
    throw new Error("Nobody asked for a recipe");
  },
};
const read = (url: string) => {
  const row: ImportRow = {
    id: crypto.randomUUID(),
    kind: "recipe",
    source_type: "link",
    source_url: url,
    source_text: null,
    photo_ids: [],
    product_id: null,
    high_protein: false,
  };
  return readImport(row, home, theWorld(url), Date.now() + 60_000);
};
const recipeOf = async (url: string) => {
  const result = await read(url);
  if (!result.ok || result.draft.type !== "recipe")
    throw new Error(JSON.stringify(result));
  return { recipe: result.draft.recipes[0], used: result.used };
};

beforeEach(() => {
  fetchText.mockClear();
  database.url = LOCAL;
  vi.stubEnv("MEALS_SAMPLE_AI", "1");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("AI_GATEWAY_API_KEY", "");
  vi.stubEnv("VERCEL_OIDC_TOKEN", "");
  return () => vi.unstubAllEnvs();
});

describe("with the switch on", () => {
  test("a pasted link is read for real, by code, and shows nothing of the sample", async () => {
    fetchText.mockResolvedValueOnce(html);
    const { recipe, used } = await recipeOf(PAGE);
    expect(recipe).toMatchObject({ title: "Rice", servings: 2 });
    expect(recipe?.steps.map((s) => s.text)).toEqual(["Cook the rice."]);
    expect(
      recipe?.parts.flatMap((p) => p.lines.map((l) => [l.name, l.question])),
    ).toEqual([
      ["rice", "none"],
      ["some stock", "line"],
    ]);
    expect(used).toBeNull();
  });

  test("the site gets its address and nothing about us", async () => {
    fetchText.mockResolvedValueOnce(html);
    await read(PAGE);
    expect(fetchText).toHaveBeenCalledTimes(1);
    const [url, options] = fetchText.mock.calls[0] ?? [];
    expect(url).toBe(PAGE);
    expect(options).not.toHaveProperty("headers");
  });

  test("a real page without recipe data ends in the plain message, never in the sample", async () => {
    fetchText.mockResolvedValueOnce(`<p>${"Fry it well. ".repeat(100)}</p>`);
    expect(await read(PAGE)).toEqual({ ok: false, code: "config" });
  });

  test.each([
    "https://127.0.0.1/",
    "https://127.0.0.1:54321/rest/v1/",
    "https://localhost/",
    "https://[::1]/",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.1/",
    "http://example.com/",
    "file:///etc/passwd",
    "no address at all",
  ])("never opened: %s", async (url) => {
    expect(await read(url)).toEqual({ ok: false, code: "blocked" });
  });

  test("only the reserved address is the sample, and it needs no network", async () => {
    const { recipe, used } = await recipeOf(SAMPLE);
    expect(recipe?.parts[0]?.lines.length).toBeGreaterThan(3);
    expect(used?.modelId).toBe("sample");
    const found = await theWorld().searchWeb("soup");
    if (!found.ok) throw new Error(found.code);
    for (const hit of found.hits) await recipeOf(hit.url);
    expect(await read("https://blocked.recipe.test/x")).toEqual({
      ok: false,
      code: "blocked",
    });
    expect(fetchText).not.toHaveBeenCalled();
    for (const url of [
      "https://recipe.test.example.com/x",
      "https://my-recipe.test/x",
      "https://example.com/recipe.test",
    ]) {
      fetchText.mockResolvedValueOnce(html);
      expect((await recipeOf(url)).recipe?.title, url).toBe("Rice");
    }
  });

  test("the pages are told to say so", () => {
    expect(samplesOn()).toBe(true);
  });
});

describe("without the switch, or with any other database", () => {
  test("the reserved address is an address like any other, and no page says 'Sample'", async () => {
    for (const [value, url] of [
      ["", LOCAL],
      ["1", "https://abcdefgh.supabase.co"],
    ] as const) {
      vi.stubEnv("MEALS_SAMPLE_AI", value);
      database.url = url;
      expect(samplesOn()).toBe(false);
      fetchText.mockResolvedValueOnce(html);
      expect((await recipeOf(SAMPLE)).recipe?.title).toBe("Rice");
      expect(await theWorld().searchWeb("soup")).toEqual({
        ok: false,
        code: "config",
      });
    }
  });
});

test("the line for each kind of sample", () => {
  expect(sampleText("photo")).toBe("Sample, not read from your photo.");
  expect(sampleText("ai")).toBe("Sample, not written for you.");
  expect(sampleText("link")).toBe("Sample, not from the web.");
});
