// The starting foods and recipes in the shapes that the app saves, and as the planner sees them. Pure: also for the tests.
import type { PlanRecipe } from "../domain/build-meal.ts";
import {
  type Per100g,
  ProductInput,
  RecipeInput,
  type Unit,
} from "../domain/drafts.ts";
import { toGrams } from "../domain/normalize.ts";
import type { Booster } from "../domain/portioning.ts";
import { FOOD_KEYS, FOODS, type FoodKey, type StarterFood } from "./foods.ts";
import {
  type Need,
  RECIPES,
  type RecipeKey,
  SERVINGS,
  type StarterRecipe,
} from "./recipes.ts";
import { USDA } from "./usda.ts";

export { FOOD_KEYS };
export const RECIPE_KEYS = Object.keys(RECIPES) as RecipeKey[];
export const foodOf = (key: FoodKey): StarterFood => FOODS[key];
export const recipeOf = (key: RecipeKey): StarterRecipe => RECIPES[key];

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

export function per100gOf(food: StarterFood): Per100g {
  const values = USDA[food.fdc];
  if (!values) throw new Error(`No USDA values for ${food.name}`);
  return values.per100g;
}

const measuresOf = (food: StarterFood): ProductInput["measures"] =>
  (["measures", "guess"] as const).flatMap((from) =>
    Object.entries(food[from] ?? {}).map(([unit, grams]) => ({
      unit: unit as ProductInput["measures"][number]["unit"],
      grams,
      source: from === "guess" ? ("estimate" as const) : ("reference" as const),
    })),
  );

/** One piece as it lies in the shop, with its peel: that is how people count what is at home. For celery that is the head, not a stalk. */
const pieceG = (food: StarterFood): number | null => {
  if (food.one) return food.one;
  const eaten = food.measures?.piece ?? food.guess?.piece;
  return eaten === undefined ? null : round(eaten / (food.usable ?? 1), 1);
};

export function starterProduct(key: FoodKey, id: string): ProductInput {
  const food = foodOf(key);
  return ProductInput.parse({
    id,
    name: food.name,
    brand: null,
    aisle: food.aisle,
    foodGroup: food.group,
    nutritionSource: "generic",
    nutritionRef: `fdc:${food.fdc}`,
    per100g: per100gOf(food),
    densityGPerMl: food.density ?? null,
    cookYield: food.cooked ?? null,
    usableFraction: food.usable ?? 1,
    packG: food.pack ?? food.one ?? null,
    portionG: food.side ?? null,
    pieceG: pieceG(food),
    boosterG: food.side ?? null,
    isSupplement: false,
    importId: null,
    measures: measuresOf(food),
    isStaple: false,
    neverBuy: food.free ?? false,
    location: food.location,
    barcode: null,
    photoId: null,
    labelAsPrinted: null,
  } satisfies ProductInput);
}

/** Grams of the eaten part. null = to taste. */
export function gramsOf([key, quantity, unit]: Need) {
  if (quantity === undefined || unit === undefined) return null;
  const food = foodOf(key);
  const grams = toGrams(quantity, unit, {
    measures: measuresOf(food),
    densityGPerMl: food.density ?? null,
  });
  if (!grams) throw new Error(`How much is 1 ${unit} of ${food.name}?`);
  const isGuess =
    grams.source === "measure" &&
    food.measures?.[unit as "cup"] === undefined &&
    food.guess?.[unit as "cup"] !== undefined;
  return {
    grams: round(grams.grams, 1),
    source: isGuess ? ("estimate" as const) : grams.source,
  };
}

export function starterRecipe(
  key: RecipeKey,
  idOf: (name: string) => string,
): RecipeInput {
  const recipe = recipeOf(key);
  return RecipeInput.parse({
    id: idOf(`recipe:${key}`),
    title: recipe.title,
    shortTitle: recipe.shortTitle,
    servings: SERVINGS,
    totalMinutes: recipe.minutes,
    slots: recipe.slots,
    tags: [],
    components: recipe.parts.map((part, i) => ({
      id: idOf(`recipe:${key}:${i}`),
      name: part.name,
      role: part.role,
      cookedWeightG: null,
      ingredients: part.needs.map((need) => {
        const [food, quantity = null, unit = "to_taste", preparation = null] =
          need;
        const grams = gramsOf(need);
        return {
          productId: idOf(`food:${food}`),
          grams: grams?.grams ?? null,
          quantity,
          unit: unit satisfies Unit,
          gramsSource: grams?.source ?? "estimate",
          preparation,
          optional: false,
        };
      }),
    })),
    steps: recipe.steps.map((step) => ({ minutes: null, ...step })),
    sourceType: "manual",
    sourceUrl: null,
    sourceSite: null,
    statedPerServing: [],
    photoId: null,
    importId: null,
  } satisfies RecipeInput);
}

/** Food that is served whole, such as eggs and tortillas. The same rule as toPart() in features/meals/planner.ts. */
function wholePieceG(part: StarterRecipe["parts"][number], cookedG: number) {
  const lines = part.needs.map((need) => ({
    quantity: need[1] ?? 0,
    unit: need[2],
    grams: gramsOf(need)?.grams ?? 0,
  }));
  const total = lines.reduce((sum, { grams }) => sum + grams, 0);
  const whole = lines.find(
    ({ quantity, unit, grams }) =>
      unit === "piece" && quantity >= SERVINGS && grams >= 0.8 * total,
  );
  return whole && Number.isInteger(whole.quantity)
    ? cookedG / whole.quantity
    : null;
}

/** The recipe as the planner sees it: the same sums as the view component_nutrition, without asking the database. */
export function planRecipeOf(
  key: RecipeKey,
  idOf: (name: string) => string,
): PlanRecipe {
  const recipe = recipeOf(key);
  return {
    id: idOf(`recipe:${key}`),
    title: recipe.title,
    servings: SERVINGS,
    parts: recipe.parts.map((part, i) => {
      const totals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 };
      let cookedG = 0;
      for (const need of part.needs) {
        const grams = gramsOf(need)?.grams ?? 0;
        const food = foodOf(need[0]);
        const per100g = per100gOf(food);
        for (const macro of Object.keys(totals) as (keyof typeof totals)[])
          totals[macro] += ((per100g[macro] ?? 0) * grams) / 100;
        cookedG += grams * (food.cooked ?? 1);
      }
      return {
        recipeComponentId: idOf(`recipe:${key}:${i}`),
        name: part.name,
        role: part.role,
        cookedG,
        cookedGMeasured: false,
        totals,
        fiberPartial: false,
        missingCount: 0,
        pieceG: wholePieceG(part, cookedG),
      };
    }),
  };
}

/** The ordinary sides that the planner may add to a plate. */
export const starterSides = (idOf: (name: string) => string): Booster[] =>
  FOOD_KEYS.flatMap((key) => {
    const food = foodOf(key);
    return food.side
      ? [
          {
            productId: idOf(`food:${key}`),
            name: food.name,
            servingG: food.side,
            per100g: per100gOf(food),
            isSupplement: false,
          },
        ]
      : [];
  });
