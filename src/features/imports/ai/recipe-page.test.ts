// @vitest-environment node
import { describe, expect, test } from "vitest";
import { pageRecipe, pageText } from "./page-recipe";
import { fetchRecipePage, recipeJsonLd } from "./recipe-url";

describe("addresses that are never opened", () => {
  test.each([
    "https://127.0.0.1/",
    "https://127.0.0.1:54321/rest/v1/",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/",
    "https://10.0.0.1/",
    "https://192.168.1.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://0x7f000001/",
    "https://2130706433/",
    "http://example.com/",
    "file:///etc/passwd",
    "data:text/html,hi",
    "https://user:password@localhost/",
  ])("%s", async (url) => {
    expect(await fetchRecipePage(url)).toEqual({ ok: false, code: "blocked" });
  });
});

const script = (json: string, type = "application/ld+json") =>
  `<script type="${type}">${json}</script>`;

describe("recipe data in a page", () => {
  test("is found in a graph, after broken blocks, and only the known fields are kept", () => {
    const html = `<html><SCRIPT>var a = "<script";</SCRIPT>${script("{broken")}${script(
      '{"@graph":[{"@type":["Recipe"],"name":"Soup","recipeIngredient":["1 onion"],"author":"x","review":[1]}]}',
    )}`;
    expect(recipeJsonLd(html)).toEqual({
      name: "Soup",
      recipeIngredient: ["1 onion"],
    });
    expect(recipeJsonLd(script('{"@type":"Article"}'))).toBeNull();
    expect(
      recipeJsonLd(script('{"@type":"Recipe","name":"x"}', "text/plain")),
    ).toBeNull();
    expect(recipeJsonLd("<p>hi</p>")).toBeNull();
  });

  test("code copies title, servings, time, steps and the site's own nutrition", () => {
    expect(
      pageRecipe({
        name: "Tom&#39;s Rice &amp; Beans",
        recipeYield: ["4", "4 servings"],
        totalTime: "PT1H5M",
        recipeIngredient: ["1 cup rice", "<b>2</b> cans beans"],
        recipeInstructions: [
          {
            "@type": "HowToSection",
            name: "Cook",
            itemListElement: [
              { "@type": "HowToStep", text: "<p>Boil.</p>" },
              { "@type": "HowToStep", text: "Serve." },
            ],
          },
        ],
        nutrition: {
          calories: "420 calories",
          proteinContent: "18 g",
          sodiumContent: "1.2 g",
          fatContent: "some",
        },
      }),
    ).toEqual({
      title: "Tom's Rice & Beans",
      servings: 4,
      totalMinutes: 65,
      lines: ["1 cup rice", "2 cans beans"],
      steps: ["Boil.", "Serve."],
      statedPerServing: [
        {
          nutrient: "energy",
          amount: 420,
          unit: "kcal",
          printed: "420 calories",
          qualifier: "exact",
        },
        {
          nutrient: "protein",
          amount: 18,
          unit: "g",
          printed: "18 g",
          qualifier: "exact",
        },
        {
          nutrient: "sodium",
          amount: 1.2,
          unit: "g",
          printed: "1.2 g",
          qualifier: "exact",
        },
      ],
    });
  });
  test("title and ingredients are all it needs", () => {
    expect(pageRecipe({ recipeIngredient: ["1 egg"] })).toEqual({
      title: "",
      servings: null,
      totalMinutes: null,
      lines: ["1 egg"],
      steps: [],
      statedPerServing: [],
    });
  });
  test("without ingredients it is no recipe; odd types do no harm", () => {
    expect(pageRecipe({ name: "x" })).toBeNull();
    expect(pageRecipe({ name: "x", recipeIngredient: "1 egg" })).toBeNull();
    expect(
      pageRecipe({
        name: 7,
        recipeIngredient: [3],
        recipeYield: null,
        totalTime: 5,
        nutrition: "no",
        recipeInstructions: { text: 5 },
      }),
    ).toMatchObject({ title: "7", lines: ["3"], servings: null, steps: [] });
  });
});

test("the text of a page without recipe data", () => {
  expect(
    pageText(
      "<head><style>p{}</style></head><nav>Menu</nav><h1>Soup</h1><p>1&nbsp;onion<br>salt</p><script>alert(1)</script><!-- no --><footer>(c)</footer>",
    ),
  ).toBe("Soup\n1 onion\nsalt");
  expect(pageText("a".repeat(100), 10)).toHaveLength(10);
});

test("three hostile megabytes are read in a moment", () => {
  const size = 3 * 1024 * 1024;
  const fill = (piece: string) => piece.repeat(Math.ceil(size / piece.length));
  for (const page of [
    fill("<script "),
    fill('<script type="application/ld+json">'),
    fill("<!--"),
    fill("<style>"),
    fill("<nav "),
    fill("<"),
    fill("</script"),
    fill(" \n"),
    `<script type="application/ld+json">${fill("[")}</script>`,
  ]) {
    const start = performance.now();
    recipeJsonLd(page);
    pageText(page);
    expect(performance.now() - start, page.slice(0, 40)).toBeLessThan(1500);
  }
});
