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
    const review = reviewDraft(many, own());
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
