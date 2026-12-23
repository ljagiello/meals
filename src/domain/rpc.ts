// Turns the reviewed shapes (camelCase) into the JSON the Postgres functions read (snake_case). The only place that knows both.
import { cleanText } from "./clean-text.ts";
import type {
  NutritionUpdate,
  ProductInput,
  RecipeInput,
  SaveImportInput,
  StockItemInput,
} from "./drafts.ts";
import type {
  IntakeEntry,
  MealGuess,
  MealSeen,
  PlannedMealInput,
  SetupEater,
} from "./plan.ts";

export type Json =
  string | number | boolean | null | Json[] | { [k: string]: Json };
/** Stored as they are: what the label or the website said, in the shape of drafts.ts. */
const AS_IS = new Set(["labelAsPrinted", "statedPerServing"]);
export const snake = (k: string): string =>
  k
    .replace(/([a-z])(\d)/g, "$1_$2")
    .replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const convert = (v: Json, keyOf = snake): Json =>
  Array.isArray(v)
    ? v.map((x) => convert(x, keyOf))
    : v !== null && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            keyOf(k),
            convert(x, AS_IS.has(k) ? (key) => key : keyOf),
          ]),
        )
      : typeof v === "string"
        ? cleanText(v) // half an emoji makes the database refuse everything
        : v;

export const productJson = (p: ProductInput): Json => convert(p);
export const recipeJson = (r: RecipeInput): Json => convert(r);
export const nutritionJson = (n: NutritionUpdate): Json => convert(n);
/** set_stock() reads one flat row per item. */
export const stockJson = (s: StockItemInput): Json =>
  convert({
    productId: s.productId,
    location: s.location,
    isStaple: s.isStaple,
    needsCheck: s.needsCheck,
    ...s.amount,
  });
/** The argument of save_import(). */
export const importJson = (i: SaveImportInput): Json => ({
  products: i.products.map(productJson),
  nutrition: i.nutrition.map(nutritionJson),
  aliases: i.aliases.map((a) => convert(a)),
  recipes: i.recipes.map(recipeJson),
  stock: i.stock.map(stockJson),
});
/** p_expected of replace_meal, confirm_meal, record_intake, cancel_meal and cancel_for_eater. */
export const seenJson = (m: MealSeen): Json => convert(m);
/** One element of save_plan(), and p_meal of replace_meal(). */
export const mealJson = (m: PlannedMealInput): Json => convert(m);
export const guessJson = (g: MealGuess): Json => convert(g);
export const entriesJson = (e: IntakeEntry[]): Json => convert(e);
/** The argument of setup_eaters(). */
export const setupJson = (e: SetupEater[]): Json => convert(e);
