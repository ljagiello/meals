// Finds the saved food behind a name. Plain code over the household's own foods; similar names are only ever offered, never chosen.
import type { Measure } from "../../domain/drafts.ts";
import { lookupCodes } from "./ai/barcodes.ts";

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
};
export type Wanted = {
  name: string;
  brand?: string | null;
  barcode?: string | null;
};

/** Words that say how a food looks or is cut, not what it is. "ground", "whole" or "low" do change the food, so they stay. */
const EMPTY_WORDS = new Set([
  "a",
  "an",
  "of",
  "the",
  "and",
  "or",
  "fresh",
  "freshly",
  "large",
  "medium",
  "small",
  "big",
  "ripe",
  "raw",
  "boneless",
  "skinless",
  "organic",
  "chopped",
  "diced",
  "sliced",
  "minced",
  "grated",
  "shredded",
  "peeled",
]);
/** "Cheddar cheese" is cheddar, but "garlic bread" is not garlic: good enough to offer, not to choose. */
const LOOSE_ENDINGS = new Set(["cheese", "fillet", "pasta", "leave", "loaf"]);

const singular = (word: string) =>
  word.length <= 3 || /(?:ss|us|is)$/.test(word)
    ? word
    : word
        .replace(/ies$/, "y")
        .replace(/(o|sh|ch|x)es$/, "$1")
        .replace(/s$/, "");

export const nameWords = (name: string): string[] =>
  name
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}|['’]/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "" && !EMPTY_WORDS.has(word))
    .map(singular);

/** Same key, same food name: word order, plural and cutting words do not matter. */
export const nameKey = (name: string) => nameWords(name).sort().join(" ");

export const aliasKey = (name: string) =>
  name.trim().toLowerCase().slice(0, 120).trim();
/** What a scan calls an item: brand and name, because two brands are two foods. */
export const scannedName = (item: { name: string; brand: string | null }) =>
  item.brand ? `${item.brand} ${item.name}` : item.name;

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

  const key = nameKey(wanted.name);
  if (key === "") return null;
  const same = foods.filter(
    (f) =>
      nameKey(f.name) === key &&
      // A scan of another brand is another food. A recipe names no brand and takes what is there.
      (wanted.brand === undefined ||
        nameKey(f.brand ?? "") === nameKey(brand ?? "")),
  );
  return same.length === 1 && same[0] ? { food: same[0], how: "name" } : null;
}

/** Saved foods it could be, best first. "rice" offers "Jasmine rice", never "rice vinegar". */
export function findSimilar(
  wanted: Wanted,
  { foods }: FoodIndex,
  limit = 4,
): SavedFood[] {
  const words = nameWords(wanted.name);
  if (words.length === 0) return [];
  const contains = (all: string[], some: string[]) =>
    some.every((word) => all.includes(word));
  const score = (food: SavedFood) => {
    const other = nameWords(food.name);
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
