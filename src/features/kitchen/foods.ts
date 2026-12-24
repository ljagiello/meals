// Finding a saved food by the words somebody typed. Pure.
import type { Location, NutritionSource, Per100g } from "@/domain/drafts";
import { nameKey, nameWords } from "@/features/imports/alias";
import type { FoodInfo } from "./stock";

export type SavedFood = FoodInfo & {
  location: Location;
  /** Other names that led to it before, in lower case. */
  aliases: string[];
  barcode: string | null;
  /** Where its numbers come from. Only to know whether a label in a photo is better. */
  source: NutritionSource;
  /** null = it has no numbers yet. */
  per100g: Pick<Per100g, "proteinG" | "carbsG" | "fatG"> | null;
};

export const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

const clean = (text: string): string => text.trim().toLowerCase();

/** The one food that is certainly meant, or null. */
export function exactFood(text: string, foods: SavedFood[]): SavedFood | null {
  const typed = clean(text);
  const key = nameKey(text);
  return (
    foods.find((food) => clean(food.name) === typed) ??
    foods.find((food) => food.aliases.includes(typed)) ??
    foods.find((food) => key !== "" && nameKey(food.name) === key) ??
    null
  );
}

/** Foods that share a word with the text, or start one like it. Most shared words first, then the shortest name. */
export function similarFoods(
  text: string,
  foods: SavedFood[],
  limit = 5,
): SavedFood[] {
  const typed = nameWords(text).filter((word) => word.length > 1);
  return foods
    .map((food) => {
      const own = [food.name, ...food.aliases].flatMap(nameWords);
      const shared = typed.filter((word) =>
        own.some(
          (other) =>
            other === word || (word.length > 2 && other.startsWith(word)),
        ),
      ).length;
      return { food, shared };
    })
    .filter(({ shared }) => shared > 0)
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        a.food.name.length - b.food.name.length ||
        a.food.name.localeCompare(b.food.name),
    )
    .slice(0, limit)
    .map(({ food }) => food);
}
