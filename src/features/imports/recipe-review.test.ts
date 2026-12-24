// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { RecipeDraft, RecipeIngredientDraft } from "@/domain/drafts";
import type { PageRecipe } from "./ai/page-recipe";
import type { LinesDraft } from "./ai/recipe-lines";
import type { FoodIndex, SavedFood } from "./match-food";
import { reviewDraft, reviewPage, stepMinutes } from "./recipe-review";
import { RecipeReview } from "./stored-draft";

const saved = (name: string): SavedFood => ({
  id: crypto.randomUUID(),
  name,
  brand: null,
  barcode: null,
  measures: [],
  densityGPerMl: null,
  proteinPer100g: null,
  isStaple: false,
  location: "cupboard",
});
const own = (...names: string[]): FoodIndex => ({
  foods: names.map(saved),
  aliases: new Map(),
  usedBarcodes: new Set(),
});
const row = (
  name: string,
  over: Partial<RecipeIngredientDraft> = {},
): RecipeIngredientDraft => ({
  originalText: `100 g ${name}`,
  name,
  quantity: 100,
  unit: "g",
  aisle: "other",
  state: "unspecified",
  gramsPerUnitEstimate: null,
  preparation: null,
  optional: false,
  unclear: false,
  ...over,
});
const draft = (
  ingredients: RecipeIngredientDraft[],
  over: Partial<RecipeDraft> = {},
): RecipeDraft => ({
  title: "Chicken fajitas",
  shortTitle: "Fajitas",
  servings: 4,
  totalMinutes: 30,
  slots: ["dinner"],
  tags: ["quick"],
  steps: [],
  printedPerServing: [],
  needsCheck: [],
  components: [{ name: "Fajitas", role: "mixed", ingredients }],
  ...over,
});
const lines = (review: RecipeReview) => review.parts.flatMap((p) => p.lines);

describe("questions", () => {
  test("one per line, the most important first", () => {
    const review = reviewDraft(
      draft([
        row("jasmine rice"),
        row("rice"),
        row("bell peppers", { quantity: null, unit: "to_taste" }),
        row("salt", { quantity: null, unit: "to_taste" }),
        row("dragon", { quantity: null, unclear: true }),
        row("lime", { quantity: null, optional: true, unit: "to_taste" }),
        row("flank steak"),
      ]),
      own("Jasmine rice", "Steak"),
      { from: "ai", written: null },
    );
    expect(lines(review).map((l) => [l.name, l.question])).toEqual([
      ["jasmine rice", "none"],
      ["rice", "none"], // "white rice" of the everyday list, and that is Jasmine rice here
      ["bell peppers", "amount"],
      ["salt", "none"],
      ["dragon", "line"],
      ["lime", "none"],
      ["flank steak", "which"],
    ]);
    expect(lines(review)[6]?.similar.map((f) => f.name)).toEqual(["Steak"]);
    expect(RecipeReview.parse(review)).toEqual(review);
  });
});

describe("amounts that the source does not say", () => {
  const page: PageRecipe = {
    title: "Chicken with rice",
    servings: 4,
    totalMinutes: null,
    lines: [
      "1/4 tsp salt",
      "1 dragon bulb",
      "1 lb chicken breast",
      "1 cup rice",
    ],
    steps: ["Cook."],
    statedPerServing: [],
  };
  const answer = (...ingredients: [number, RecipeIngredientDraft][]) => ({
    shortTitle: "Chicken",
    slots: ["dinner" as const],
    stepTitles: [],
    components: [
      {
        name: "Dish",
        role: "mixed" as const,
        ingredients: ingredients.map(([line, one]) => ({ ...one, line })),
      },
    ],
  });
  const shown = (review: RecipeReview) =>
    lines(review).map((l) => [l.name, l.quantity, l.unit, l.question, l.text]);

  test("a page: another amount, a second food on one line, a bulb of 19 kg", () => {
    const review = reviewPage(
      page,
      answer(
        [1, row("salt", { quantity: 500 })],
        [
          2,
          row("dragon bulb", {
            quantity: 1,
            unit: "piece",
            gramsPerUnitEstimate: 19_000,
          }),
        ],
        [3, row("chicken breast", { quantity: 1, unit: "lb" })],
        [4, row("rice", { quantity: 1, unit: "cup" })],
        [4, row("peanuts", { quantity: 200 })],
      ),
      own(),
    );
    expect(shown(review)).toEqual([
      ["salt", 0.25, "tsp", "line", "1/4 tsp salt"],
      ["dragon bulb", 1, "piece", "line", "1 dragon bulb"],
      ["chicken breast", 1, "lb", "none", "1 lb chicken breast"],
      ["rice", 1, "cup", "none", "1 cup rice"],
      ["peanuts", null, "to_taste", "line", "1 cup rice"],
    ]);
    expect(lines(review)[1]?.gramsPerUnitEstimate).toBeNull();
  });
  test("a text: the model cannot make up the line it says it copied", () => {
    const review = reviewDraft(
      draft([
        row("salt", { originalText: "500 g salt", quantity: 500 }),
        row("rice", { originalText: "1 cup rice", quantity: 1, unit: "cup" }),
      ]),
      own(),
      { from: "text", text: page.lines.join("\n") },
    );
    expect(shown(review)).toEqual([
      ["salt", 0.25, "tsp", "line", "1/4 tsp salt"],
      ["rice", 1, "cup", "none", "1 cup rice"],
    ]);
  });
  test("a photo: the amount and the copied line must agree", () => {
    const review = reviewDraft(
      draft([row("salt", { originalText: "1/4 tsp salt", quantity: 500 })]),
      own(),
      { from: "photo" },
    );
    expect(shown(review)).toEqual([
      ["salt", 0.25, "tsp", "line", "1/4 tsp salt"],
    ]);
  });
  test("a pinch of something new is no question, whatever it may weigh", () => {
    const pinch = { quantity: 1, unit: "pinch" as const };
    const review = reviewDraft(
      draft([
        row("salt", {
          ...pinch,
          originalText: "szczypta soli",
          gramsPerUnitEstimate: 0.3,
        }),
        row("sumac", {
          ...pinch,
          originalText: "pinch of sumac",
          gramsPerUnitEstimate: 0.4,
        }),
      ]),
      own(),
      { from: "photo" },
    );
    expect(shown(review)).toEqual([
      ["salt", 1, "pinch", "none", "szczypta soli"],
      ["sumac", 1, "pinch", "none", "pinch of sumac"],
    ]);
  });
  test("a guessed weight does not matter for a food that is known", () => {
    const onion = {
      ...saved("Onions"),
      measures: [
        { unit: "piece" as const, grams: 110, source: "label" as const },
      ],
    };
    const review = reviewDraft(
      draft([
        row("onions", {
          originalText: "2 onions",
          quantity: 2,
          unit: "piece",
          gramsPerUnitEstimate: 19_000,
        }),
      ]),
      { ...own(), foods: [onion] },
      { from: "photo" },
    );
    expect(shown(review)).toEqual([["onions", 2, "piece", "none", "2 onions"]]);
  });
});

describe("foods", () => {
  test("a saved food is used, an everyday one comes with numbers, any other is only a name", () => {
    const review = reviewDraft(
      draft([
        row("olive oil"),
        row("yellow onion"),
        row("harissa", { aisle: "spices_sauces" }),
        row("Harissa"),
      ]),
      own("Olive oil"),
      { from: "ai", written: null },
    );
    const [oil, onion, harissa, again] = lines(review);
    expect(oil?.newFood).toBeNull();
    expect(onion?.newFood).toMatchObject({
      name: "Onions",
      nutritionSource: "generic",
    });
    expect(harissa?.newFood).toMatchObject({
      name: "Harissa",
      aisle: "spices_sauces",
      nutritionSource: "missing",
      per100g: null,
    });
    expect(again?.food.id).toBe(harissa?.food.id); // created once
  });
});

describe("a page with recipe data", () => {
  const page: PageRecipe = {
    title: "Tomato soup",
    servings: 4,
    totalMinutes: 40,
    lines: ["2 cups tomatoes", "1 tsp salt", "a good splash of cream"],
    steps: ["Simmer for 20 to 25 minutes.", "Serve."],
    statedPerServing: [],
  };
  test("AI sorts, code keeps the page's words and asks about lost lines", () => {
    const sorted: LinesDraft = {
      shortTitle: "Soup",
      slots: ["lunch", "lunch"],
      stepTitles: ["Simmer the soup", "Serve"],
      components: [
        {
          name: "Soup",
          role: "mixed",
          ingredients: [
            { ...row("tomatoes", { quantity: 2, unit: "cup" }), line: 1 },
            { ...row("butter"), line: 9 },
          ],
        },
      ],
    };
    const review = reviewPage(page, sorted, own());
    expect(lines(review).map((l) => [l.text, l.question])).toEqual([
      ["2 cups tomatoes", "none"],
      ["1 tsp salt", "line"],
      ["a good splash of cream", "line"],
    ]);
    expect(review.steps).toEqual([
      {
        title: "Simmer the soup",
        text: "Simmer for 20 to 25 minutes.",
        minutes: 20,
      },
      { title: "Serve", text: "Serve.", minutes: null },
    ]);
    expect(review.slots).toEqual(["lunch"]);
  });
  test("without AI code reads what it can", () => {
    const review = reviewPage(page, null, own());
    expect(
      lines(review).map((l) => [l.name, l.quantity, l.unit, l.question]),
    ).toEqual([
      ["tomatoes", 2, "cup", "none"],
      ["salt", 1, "tsp", "none"],
      ["a good splash of cream", null, "to_taste", "line"],
    ]);
    expect(RecipeReview.parse(review)).toEqual(review);
  });
  test("a can is the canned food, and the printed weight counts when the usual can is bigger", () => {
    const [beans, diced, crushed, thyme] = lines(
      reviewPage(
        {
          ...page,
          lines: [
            "1 (15-ounce) can black beans, drained",
            "1 can diced tomatoes",
            "1 (15-ounce) can crushed tomatoes",
            "2 sprigs thyme",
          ],
        },
        null,
        own(),
      ),
    );
    expect([beans?.quantity, beans?.unit]).toEqual([1, "can"]);
    expect(diced?.food.name).toMatch(/^Canned/);
    expect([crushed?.quantity, crushed?.unit]).toEqual([15, "oz"]);
    expect(thyme?.food.name).not.toMatch(/dried/i);
  });
  test("salt and pepper are two foods, and a heading is the name of a part", () => {
    const review = reviewPage(
      {
        ...page,
        lines: [
          "1 cup rice",
          "Salt and freshly ground black pepper",
          "For the sauce:",
          "1 tbsp soy sauce",
        ],
      },
      null,
      own(),
    );
    expect(review.parts.map((p) => p.lines.map((l) => l.name))).toEqual([
      ["rice", "Salt", "Black pepper"],
      ["soy sauce"],
    ]);
    expect(review.parts[1]?.name).toBe("Sauce");
  });
  test("more than five parts become five and nothing is lost", () => {
    const many = draft([], {
      components: Array.from({ length: 8 }, (_, i) => ({
        name: `Part ${i}`,
        role: "mixed" as const,
        ingredients: i === 2 ? [] : [row(`food ${"abcdefgh"[i]}`)],
      })),
    });
    const review = reviewDraft(many, own(), { from: "photo" });
    expect(review.parts.map((p) => p.lines.length)).toEqual([1, 1, 1, 1, 3]);
  });
});

test("waiting times inside a step", () => {
  for (const [text, minutes] of [
    ["Simmer for 10 to 12 minutes.", 10],
    ["Bake 1.5 hours", 90],
    ["Rest ½ hour", 30],
    ["Cook 25-30 mins", 25],
    ["Heat the oven to 400 °F", null],
    ["Add 2 cups of water", null],
    ["Stir for 0 minutes", null],
  ] as const)
    expect(stepMinutes(text), text).toBe(minutes);
});
