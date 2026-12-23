// Finds the saved food behind a name. Plain code over the household's own foods; similar names are only ever offered, never chosen.

import { FOODS, type FoodKey } from "../../content/foods.ts";
import type { Measure } from "../../domain/drafts.ts";
import { lookupCodes } from "./ai/barcodes.ts";
import { aliasKey, nameKey, nameWords, scannedName } from "./alias.ts";
import { everydayNames } from "./everyday.ts";

export { aliasKey, nameKey, nameWords, scannedName };

export type SavedFood = {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  measures: Measure[];
  densityGPerMl: number | null;
  proteinPer100g: number | null;
  isStaple: boolean;
  location: "fridge" | "freezer" | "cupboard";
};
export type FoodIndex = {
  foods: SavedFood[];
  /** Names that led to a food before, in lower case. */
  aliases: Map<string, string>;
  /** Barcodes of foods that were put away for good. The database keeps a code to one food. */
  usedBarcodes: Set<string>;
};
export type Wanted = {
  name: string;
  brand?: string | null;
  barcode?: string | null;
};

/** "Cheddar cheese" is cheddar, but "garlic bread" is not garlic: good enough to offer, not to choose. */
const LOOSE_ENDINGS = new Set([
  "cheese",
  "fish",
  "fillet",
  "pasta",
  "leave",
  "loaf",
]);

const EVERYDAY = everydayNames(nameKey);
/** The food of the starting list that this name means, such as "Onions" for "yellow onion". null = not on the list. */
export function everydayFood(name: string): FoodKey | null {
  const key = EVERYDAY.get(nameKey(name));
  if (!key) return null;
  // Fresh thyme is not dried thyme.
  return isFresh(name) && /^(dried|canned|frozen)\b/i.test(FOODS[key].name)
    ? null
    : key;
}
const isFresh = (name: string) => /\bfresh\b/i.test(name);
/** Two names with the same key are one food. */
const foodKey = (name: string) =>
  everydayFood(name) ??
  (EVERYDAY.has(nameKey(name)) ? `fresh ${nameKey(name)}` : nameKey(name));

/** Barcode, then a name that led to this food before, then the same brand and name. */
export function findKnown(
  wanted: Wanted,
  { foods, aliases }: FoodIndex,
): { food: SavedFood; how: "alias" | "barcode" | "name" } | null {
  const code = wanted.barcode ? lookupCodes(wanted.barcode)[0] : undefined;
  if (code) {
    const food = foods.find(
      (f) => f.barcode !== null && lookupCodes(f.barcode)[0] === code,
    );
    if (food) return { food, how: "barcode" };
  }
  const brand = wanted.brand ?? null;
  const id = aliases.get(aliasKey(scannedName({ name: wanted.name, brand })));
  const learned = id && foods.find((f) => f.id === id);
  if (learned) return { food: learned, how: "alias" };

  const key = foodKey(wanted.name);
  if (key === "") return null;
  const same = foods.filter(
    (f) =>
      foodKey(f.name) === key &&
      // A scan of another brand is another food. A recipe names no brand and takes what is there.
      (wanted.brand === undefined ||
        nameKey(f.brand ?? "") === nameKey(brand ?? "")),
  );
  return same.length === 1 && same[0] ? { food: same[0], how: "name" } : null;
}

/** A photo often shows only "cheese" or "fish": then every saved one is offered. */
const KINDS: Record<string, RegExp> = {
  cheese:
    /\b(cheddar|mozzarella|parmesan|feta|gouda|ricotta|brie|swiss|provolone|gruyere|havarti)\b/,
  fish: /\b(salmon|cod|tilapia|trout|tuna|halibut)\b/,
};
function withKind(name: string): string[] {
  const words = nameWords(name);
  for (const [kind, names] of Object.entries(KINDS))
    if (!words.includes(kind) && names.test(name.toLowerCase()))
      words.push(kind);
  return words;
}

/** Saved foods it could be, best first. "rice" offers "Jasmine rice", never "rice vinegar". */
export function findSimilar(
  wanted: Wanted,
  { foods }: FoodIndex,
  limit = 4,
): SavedFood[] {
  const words = withKind(wanted.name);
  if (words.length === 0) return [];
  const contains = (all: string[], some: string[]) =>
    some.every((word) => all.includes(word));
  const score = (food: SavedFood) => {
    const other = withKind(food.name);
    if (other.length === 0) return 0;
    if (!contains(other, words) && !contains(words, other)) return 0;
    const [short, long] =
      words.length <= other.length ? [words, other] : [other, words];
    const end = long.at(-1) ?? "";
    const sameThing = short.at(-1) === end || LOOSE_ENDINGS.has(end);
    return sameThing ? short.length / long.length : 0;
  };
  return foods
    .map((food) => ({ food, points: score(food) }))
    .filter(({ points }) => points > 0)
    .sort(
      (a, b) => b.points - a.points || a.food.name.localeCompare(b.food.name),
    )
    .slice(0, limit)
    .map(({ food }) => food);
}
