// The list of recipes: in which order, what each is made of and what has to be bought for it. Pure.
import {
  type InStock,
  isAllAtHome,
  type MealUse,
  type Need,
  needsByMeal,
  needsOfDish,
  toBuy,
  type Use,
} from "@/domain/needs";

/** One line of a recipe, for the recipe's own number of servings. */
export type Line = Omit<Use, "isSide"> & {
  usableFraction: number;
  neverBuy: boolean;
};
export type ListedRecipe = {
  id: string;
  title: string;
  shortTitle: string | null;
  minutes: number | null;
  servings: number;
  /** One rating per person, -1 to 2. */
  ratings: number[];
  lastCookedOn: string | null;
  lines: Line[];
};
export type RecipeRow = {
  id: string;
  name: string;
  minutes: number | null;
  /** Its foods, for the next meal it is planned for, else for everybody. */
  needs: Need[];
};

/** What a recipe takes for so many people, each food once. */
export function usesOf(
  { lines, servings }: Pick<ListedRecipe, "lines" | "servings">,
  people: number,
): Use[] {
  const factor = people / servings;
  const foods = Map.groupBy(
    lines.filter(({ neverBuy }) => !neverBuy),
    ({ productId }) => productId,
  );
  return [...foods.values()].flatMap((same) => {
    const [first] = same;
    if (!first) return [];
    const { usableFraction, neverBuy: _, ...food } = first;
    const known = same.flatMap(({ grams }) => (grams === null ? [] : [grams]));
    return [
      {
        ...food,
        grams: known.length
          ? (known.reduce((a, b) => a + b, 0) * factor) / usableFraction
          : null,
        isOpen: same.some(({ isOpen }) => isOpen),
        isOptional: same.every(({ isOptional }) => isOptional),
        isSide: false,
      },
    ];
  });
}

/** The remark beside a dish: "all at home", "3 to buy", or nothing if nobody can say. */
export function homeRemark(needs: Need[]): string | undefined {
  const missing = toBuy(needs);
  if (missing > 0) return `${missing} to buy`;
  return isAllAtHome(needs) ? "all at home" : undefined;
}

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

export function recipeRows(input: {
  recipes: ListedRecipe[];
  planned: MealUse[];
  stock: InStock[];
  today: string;
  /** How many people usually eat. */
  people: number;
  /** The meal that gets another dish: its food is free again. */
  insteadOf?: string | null;
}): RecipeRow[] {
  const { recipes, planned, stock, today, people, insteadOf = null } = input;
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  // In the order of the meals, each recipe with the first one.
  const next = new Map<string, Need[]>();
  const recipeOf = new Map(
    planned.map(({ mealId, recipeId }) => [mealId, recipeId]),
  );
  for (const [mealId, needs] of needsByMeal(planned, stock).byMeal) {
    const id = recipeOf.get(mealId);
    if (id && !next.has(id)) next.set(id, needs);
  }
  const row = (recipe: ListedRecipe, needs: Need[]): RecipeRow => ({
    id: recipe.id,
    name: recipe.shortTitle ?? recipe.title,
    minutes: recipe.minutes,
    needs,
  });
  return [
    ...[...next].flatMap(([id, needs]) => {
      const recipe = byId.get(id);
      return recipe ? [row(recipe, needs)] : [];
    }),
    ...recipes
      .filter((recipe) => !next.has(recipe.id))
      .toSorted(
        (a, b) =>
          appeal(b, today) - appeal(a, today) || a.title.localeCompare(b.title),
      )
      .map((recipe) =>
        row(
          recipe,
          needsOfDish(usesOf(recipe, people), planned, stock, insteadOf),
        ),
      ),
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
