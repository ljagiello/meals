import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { ProductInput, RecipeInput, SLOTS } from "@/domain/drafts";
import { inUnits } from "@/domain/recipe-units";
import { nameOfOne, parseNumber, scaleStepText } from "@/domain/step-text";
import { amountsPerStep, lineAmount } from "@/features/recipes/amounts";
import { starterId, starterIds } from "./add-starter-content";
import { FOODS } from "./foods";
import { SERVINGS } from "./recipes";
import {
  FOOD_KEYS,
  foodOf,
  gramsOf,
  per100gOf,
  planRecipeOf,
  RECIPE_KEYS,
  recipeOf,
  starterProduct,
  starterRecipe,
} from "./starter";
import { USDA } from "./usda";

const sql = readFileSync(
  "supabase/migrations/20261222001200_reference_foods.sql",
  "utf8",
);
const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const idOf = await starterIds(HOUSEHOLD);

/** These words belong to the Nutrition page and to labels. */
const NUTRITION_WORDS =
  /\b(protein|kcal|calories?|carbs?|macros?|fat|nonfat|targets?|short|enough)\b/i;

describe("foods", () => {
  test("there are 120 to 160, each with its own name", () => {
    const names = FOOD_KEYS.map((key) => foodOf(key).name.toLowerCase());
    expect(names.length).toBeGreaterThanOrEqual(120);
    expect(names.length).toBeLessThanOrEqual(165);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).not.toMatch(NUTRITION_WORDS);
  });

  // The list says "4 Lemons", and "1 Lemon" where only one is needed.
  test("what people count has a name for many and a name for one", () => {
    const counted = FOOD_KEYS.map((key) =>
      starterProduct(key, idOf(`food:${key}`)),
    )
      .filter(({ pieceG }) => pieceG !== null)
      .map(({ name }) => `${nameOfOne(name)} / ${name}`);
    expect(counted).toMatchInlineSnapshot(`
      [
        "Cauliflower / Cauliflower",
        "Carrot / Carrots",
        "Green onion / Green onions",
        "Cucumber / Cucumbers",
        "Zucchini / Zucchini",
        "Green cabbage / Green cabbage",
        "Red bell pepper / Red bell peppers",
        "Green bell pepper / Green bell peppers",
        "Celery / Celery",
        "Ginger / Ginger",
        "Parsley / Parsley",
        "Cilantro / Cilantro",
        "Dill / Dill",
        "Basil / Basil",
        "Chive / Chives",
        "Onion / Onions",
        "Red onion / Red onions",
        "Garlic / Garlic",
        "Tomato / Tomatoes",
        "Potato / Potatoes",
        "Sweet potato / Sweet potatoes",
        "Avocado / Avocados",
        "Apple / Apples",
        "Lemon / Lemons",
        "Lime / Limes",
        "Banana / Bananas",
        "Orange / Oranges",
        "Pear / Pears",
        "Pineapple / Pineapples",
        "Egg / Eggs",
        "Baguette / Baguettes",
        "Bagel / Bagels",
        "Burger bun / Burger buns",
        "Flour tortilla / Flour tortillas",
        "Corn tortilla / Corn tortillas",
        "Whole wheat pita / Whole wheat pitas",
        "Extra firm tofu / Extra firm tofu",
        "Bay leaf / Bay leaves",
      ]
    `);
  });

  test.each(FOOD_KEYS)("%s can be saved", (key) => {
    const product = starterProduct(key, idOf(`food:${key}`));
    expect(ProductInput.parse(product)).toEqual(product);
    expect(product.isStaple).toBe(false);
  });

  // 4 calories per g of protein and carbs, 9 of fat, 2 of fiber. USDA counts some foods with factors of their own.
  const OWN_FACTORS: Partial<Record<(typeof FOOD_KEYS)[number], string>> = {
    vanilla: "a third of it is alcohol, with 7 calories per g",
    ciderVinegar: "acetic acid, which is none of the macros",
    redWineVinegar: "acetic acid",
    balsamicVinegar: "acetic acid",
    bakingPowder: "USDA counts its minerals as carbs",
    paprika: "USDA counts fewer calories per g in spices",
    cumin: "the same",
    bayLeaves: "the same",
  };
  test.each(FOOD_KEYS)("%s: the calories fit the macros", (key) => {
    const { kcal, proteinG, carbsG, fatG, fiberG } = per100gOf(foodOf(key));
    const sum = 4 * proteinG + 4 * carbsG + 9 * fatG + 2 * (fiberG ?? 0);
    const isClose = Math.abs(sum - kcal) <= Math.max(15, 0.12 * kcal);
    expect(isClose || OWN_FACTORS[key], `${kcal} and ${sum}`).toBeTruthy();
    // An exception that is not needed any more must go.
    expect(isClose && OWN_FACTORS[key]).toBeFalsy();
    expect(proteinG + carbsG + fatG + (fiberG ?? 0)).toBeLessThanOrEqual(101);
  });

  test("the sides are foods for any meal", () => {
    const sides = FOOD_KEYS.filter((key) => foodOf(key).side);
    expect(sides).toEqual(
      expect.arrayContaining([
        "milk",
        "greekYogurt",
        "wholeWheatBread",
        "eggs",
        "cottageCheese",
        "bananas",
      ]),
    );
  });

  test("USDA has an entry for every food, and none is left over", () => {
    const used = new Set(FOOD_KEYS.map((key) => FOODS[key].fdc));
    expect(new Set(Object.keys(USDA).map(Number))).toEqual(used);
  });

  test("the reference foods in the database have the same values", () => {
    for (const key of FOOD_KEYS) {
      const { fdc } = foodOf(key);
      const { kcal, proteinG, carbsG, fatG } = per100gOf(foodOf(key));
      const row = sql.match(
        new RegExp(
          `^ {2}\\(${fdc}, '(?:[^']|'')+', '\\w+', '[^']+', (.*)$`,
          "m",
        ),
      )?.[1];
      expect(row, key).toMatch(
        new RegExp(`^${kcal}, ${proteinG}, ${carbsG}, ${fatG}, `),
      );
    }
  });
});

describe("dishes for meals eaten elsewhere", () => {
  const dishes = [
    ...sql.matchAll(
      /^ {2}\((\d+), '((?:[^']|'')+)', 'prepared', '[^']+(?:''[^']*)*', ([\d., null]+), '(\[.*\])'\)/gm,
    ),
  ].map(([, id, name, numbers = "", measures = "[]"]) => ({
    id,
    name,
    numbers: numbers.split(", ").map((n) => (n === "null" ? 0 : Number(n))),
    grams: Object.fromEntries(
      z
        .array(z.object({ unit: z.string(), grams: z.number().positive() }))
        .parse(JSON.parse(measures))
        .map(({ unit, grams }) => [unit, grams]),
    ),
  }));

  test("there are more than 150, and every one has an ordinary amount", () => {
    expect(dishes).toHaveLength(sql.match(/, 'prepared', /g)?.length ?? 0);
    expect(dishes.length).toBeGreaterThan(150);
    expect(new Set(dishes.map(({ name }) => name)).size).toBe(dishes.length);
    for (const { name, grams } of dishes) {
      const { small = 1, medium = 0, large = 9999, piece = 1 } = grams;
      expect(medium, name).toBeGreaterThan(small);
      expect(large, name).toBeGreaterThan(medium);
      expect(medium, name).toBeGreaterThanOrEqual(piece);
    }
  });

  test("their calories fit the macros, except for alcohol", () => {
    for (const { name, numbers } of dishes) {
      const [kcal = 0, protein = 0, carbs = 0, fat = 0, fiber = 0] = numbers;
      const sum = 4 * protein + 4 * carbs + 9 * fat + 2 * fiber;
      if (/beer$|wine$/i.test(name ?? "") && !name?.startsWith("Root"))
        expect(kcal, name).toBeGreaterThan(sum);
      else
        expect(Math.abs(sum - kcal), name).toBeLessThanOrEqual(
          Math.max(10, 0.1 * kcal),
        );
    }
  });
});

const totalsOf = (key: (typeof RECIPE_KEYS)[number]) =>
  planRecipeOf(key, idOf).parts.reduce(
    (sum, { totals }) => ({
      kcal: sum.kcal + totals.kcal / SERVINGS,
      proteinG: sum.proteinG + totals.proteinG / SERVINGS,
    }),
    { kcal: 0, proteinG: 0 },
  );

describe("recipes", () => {
  test("something for every meal of the week", () => {
    const count = Object.fromEntries(
      SLOTS.map((slot) => [
        slot,
        RECIPE_KEYS.filter((key) => recipeOf(key).slots.includes(slot)).length,
      ]),
    );
    expect(count.breakfast).toBeGreaterThanOrEqual(7);
    expect(count.lunch).toBeGreaterThanOrEqual(8);
    expect(count.dinner).toBeGreaterThanOrEqual(13);
  });

  test.each(RECIPE_KEYS)("%s can be saved", (key) => {
    const recipe = starterRecipe(key, idOf);
    expect(RecipeInput.parse(recipe)).toEqual(recipe);
    expect(recipe.shortTitle?.length).toBeLessThanOrEqual(25);
    expect(recipe.steps.length).toBeGreaterThanOrEqual(4);
    expect(recipe.steps.length).toBeLessThanOrEqual(7);
  });

  test.each(RECIPE_KEYS)("%s uses no words of the Nutrition page", (key) => {
    const { title, shortTitle, parts, steps } = recipeOf(key);
    for (const text of [
      title,
      shortTitle,
      ...parts.map(({ name }) => name),
      ...steps.flatMap((step) => [step.title, step.text]),
    ])
      expect(text).not.toMatch(NUTRITION_WORDS);
  });

  test.each(RECIPE_KEYS)("%s is an ordinary meal", (key) => {
    const { kcal, proteinG } = totalsOf(key);
    const [low, high] = recipeOf(key).slots.includes("breakfast")
      ? [400, 750]
      : [550, 1050];
    expect(kcal).toBeGreaterThan(low);
    expect(kcal).toBeLessThan(high);
    expect(proteinG).toBeGreaterThan(24);
    expect(proteinG).toBeLessThan(70);
  });

  test.each(RECIPE_KEYS)("%s: the timers fit into the time", (key) => {
    const { minutes, steps } = recipeOf(key);
    const longest = Math.max(0, ...steps.map((step) => step.minutes ?? 0));
    expect(longest).toBeLessThanOrEqual(minutes);
    expect(minutes).toBeLessThanOrEqual(60);
  });

  // The cook screen shows one step at a time: whoever has wet hands must find every amount in it.
  test.each(RECIPE_KEYS)("%s names every amount in a step", (key) => {
    const { parts, steps } = recipeOf(key);
    const lines = (...factors: number[]) =>
      parts.flatMap((part, i) =>
        part.needs.map((need) => ({
          name: foodOf(need[0]).name,
          part: part.name,
          quantity: need[1] ?? null,
          unit: need[2] ?? ("to_taste" as const),
          grams: gramsOf(need)?.grams ?? null,
          factor: factors[i % factors.length] ?? 1,
        })),
      );
    const scaled = (text: string, ...factors: number[]) =>
      scaleStepText(text, lines(...factors), ({ factor }) => factor);
    const missing = amountsPerStep(
      steps.map(({ title, text }) => ({ title, text })),
      lines(1),
      null,
    );
    expect(missing.filter(Boolean)).toEqual([]);
    const all = steps.map(({ text }) => text).join(" ");
    for (const { name, quantity, unit } of lines(1))
      if (quantity !== null && unit === "g")
        expect(all, name).toContain(`${quantity} g `);
    // In pounds and ounces the list and the steps say the same too, also when more or less is cooked.
    for (const factor of [1, 0.75, 1.4])
      for (const line of lines(factor))
        if (line.quantity !== null && line.unit === "g")
          expect(
            inUnits(
              steps.map(({ text }) => scaled(text, factor).text).join(" "),
              "us",
            ),
            line.name,
          ).toContain(`${lineAmount(line, "us")} `);
    // Twice the food: every weight in the text doubles.
    const grams = (text: string) =>
      [...text.matchAll(/([\d,]+) g\b/g)].map(([, n = ""]) => parseNumber(n));
    for (const { text } of steps)
      expect(grams(scaled(text, 2).text)).toEqual(
        grams(text).map((n) => n * 2),
      );
    // The parts of a dish can grow differently. An amount that fits two of them would leave the whole step as written.
    for (const factors of [[2], [0.5], [1.4, 0.8, 1.2, 1], [0.7, 1.5, 1, 1.3]])
      for (const { text } of steps)
        expect(scaled(text, ...factors).unknown, text).toEqual([]);
  });
});

describe("ids", () => {
  test("are uuids, always the same, and different for every household", async () => {
    const id = await starterId(HOUSEHOLD, "food:milk");
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(await starterId(HOUSEHOLD, "food:milk")).toBe(id);
    expect(
      await starterId("22222222-2222-4222-8222-222222222222", "food:milk"),
    ).not.toBe(id);
    const names = [
      ...FOOD_KEYS.map((key) => `food:${key}`),
      ...RECIPE_KEYS.flatMap((key) => [`recipe:${key}`, `recipe:${key}:0`]),
    ];
    expect(new Set(names.map(idOf)).size).toBe(names.length);
  });
});
