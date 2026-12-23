// The list of recipes: in which order, and which of them need no shopping. Pure.
import { SLOTS, type Slot } from "@/domain/drafts";
import {
  type Amounts,
  addTo,
  amountsOf,
  isAllAtHome,
  type Stock,
  surelyThere,
  type Takes,
} from "./at-home";

export type ListedRecipe = {
  id: string;
  title: string;
  shortTitle: string | null;
  minutes: number | null;
  servings: number;
  /** One rating per person, -1 to 2. */
  ratings: number[];
  lastCookedOn: string | null;
  parts: { id: string; takes: Takes }[];
};
/** A meal from today on that will be cooked. */
export type SoonMeal = {
  date: string;
  slot: Slot;
  recipeId: string;
  /** Recipe part -> how much of its amount is cooked. */
  factors: Map<string, number>;
};
export type RecipeRow = {
  id: string;
  name: string;
  minutes: number | null;
  allAtHome: boolean;
};

const DAYS = 30;
const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Liked and not had lately comes first. A month without it is as good as never. */
function appeal(recipe: ListedRecipe, today: string): number {
  const liked = recipe.ratings.length
    ? recipe.ratings.reduce((a, b) => a + b, 0) / recipe.ratings.length
    : 0;
  const since = recipe.lastCookedOn
    ? Math.min(DAYS, Math.max(0, daysBetween(recipe.lastCookedOn, today)))
    : DAYS;
  return since / DAYS + liked / 2;
}

const takenBy = (recipe: ListedRecipe, meal: SoonMeal): Amounts =>
  recipe.parts.reduce<Amounts>(
    (sum, part) =>
      addTo(sum, amountsOf(part.takes, meal.factors.get(part.id) ?? 1)),
    new Map(),
  );

export function recipeRows(input: {
  recipes: ListedRecipe[];
  soon: SoonMeal[];
  stock: Stock;
  today: string;
  /** How many people usually eat. */
  people: number;
}): RecipeRow[] {
  const { recipes, today, people } = input;
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const soon = input.soon.toSorted(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot),
  );
  const there = surelyThere(input.stock);
  let before: Amounts = new Map();
  const planned = new Map<string, boolean>();
  for (const meal of soon) {
    const recipe = byId.get(meal.recipeId);
    if (!recipe) continue;
    const needed = takenBy(recipe, meal);
    if (!planned.has(recipe.id))
      planned.set(recipe.id, isAllAtHome(needed, there, before));
    before = addTo(before, needed);
  }
  const row = (recipe: ListedRecipe, allAtHome: boolean): RecipeRow => ({
    id: recipe.id,
    name: recipe.shortTitle ?? recipe.title,
    minutes: recipe.minutes,
    allAtHome,
  });
  return [
    ...[...planned].flatMap(([id, allAtHome]) => {
      const recipe = byId.get(id);
      return recipe ? [row(recipe, allAtHome)] : [];
    }),
    ...recipes
      .filter((recipe) => !planned.has(recipe.id))
      .toSorted(
        (a, b) =>
          appeal(b, today) - appeal(a, today) || a.title.localeCompare(b.title),
      )
      .map((recipe) => {
        const takes = recipe.parts.flatMap((part) => part.takes);
        const needed = amountsOf(takes, people / recipe.servings);
        return row(recipe, isAllAtHome(needed, there, before));
      }),
  ];
}

/** Every word somebody typed, anywhere in either name. */
export function matching<
  R extends { title: string; shortTitle: string | null },
>(recipes: R[], text: string): R[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return recipes.filter(({ title, shortTitle }) => {
    const name = `${title} ${shortTitle ?? ""}`.toLowerCase();
    return words.every((word) => name.includes(word));
  });
}
