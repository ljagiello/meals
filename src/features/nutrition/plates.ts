// What each person gets from one meal: the plates of a plan, added up the way day_slots() and missing_food() do it for the Nutrition page. Pure.
import type { Slot } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import { SMALL_G } from "./summary";

/** Per 100 g. */
export type Per100g = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
};
/** One meal as it is planned, with what is in its sides. */
export type PlannedPlates = {
  slot: Slot;
  components: Omit<
    PlannedMealInput["components"][number],
    "name" | "role" | "cookedGMeasured" | "fiberPartial"
  >[];
  portions: Pick<
    PlannedMealInput["portions"][number],
    "position" | "eaterId" | "grams"
  >[];
  /** `hasNumbers` = false: nobody knows yet what is in this food. */
  sides: {
    eaterId: string;
    name: string;
    grams: number;
    per100g: Per100g;
    hasNumbers: boolean;
  }[];
};
/** Recipe part -> the grams in the whole recipe of each of its foods without nutrition. null = no amount given. */
export type MissingFoods = Map<string, (number | null)[]>;

export type Plate = {
  kcal: number;
  proteinG: number;
  /** Fiber included, as on a US label. null = part of it is a guess, and guesses have no carbs or fat. */
  carbsG: number | null;
  fatG: number | null;
  /** So much food has no nutrition yet that it can matter. */
  atLeast: boolean;
  /** The sides that change the numbers. */
  sides: string[];
};
/** One row of day_slots(): one person, one meal. */
export type Known = {
  eaterId: string;
  slot: Slot;
  state: string;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  missingCount: number;
};

export type Day = {
  meals: PlannedPlates[];
  known: Known[];
  /** Rows of missing_food(): what is over or recorded. */
  missing: { eaterId: string; slot: Slot; grams: number | null }[];
};
/** The day with another meal in this place: what was planned or eaten there does not count. */
export const withMeal = (day: Day, meal: PlannedPlates): Day => {
  const isElsewhere = ({ slot }: { slot: Slot }) => slot !== meal.slot;
  return {
    meals: [...day.meals.filter(isElsewhere), meal],
    known: day.known.filter(isElsewhere),
    missing: day.missing.filter(isElsewhere),
  };
};

/** The database adds up decimals. This takes away what floating point adds, so that both round the same way. */
const exact = (n: number) => Math.round(n * 1e6) / 1e6;

function added(meal: PlannedPlates, eaterId: string) {
  const sum = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
  const eat = (food: Per100g, grams: number) => {
    sum.kcal += (food.kcal * grams) / 100;
    sum.proteinG += (food.proteinG * grams) / 100;
    sum.carbsG += ((food.carbsG + (food.fiberG ?? 0)) * grams) / 100;
    sum.fatG += (food.fatG * grams) / 100;
  };
  for (const { position, grams, eaterId: who } of meal.portions) {
    const part = meal.components.find((c) => c.position === position);
    if (who === eaterId && part) eat(part, grams);
  }
  for (const side of meal.sides)
    if (side.eaterId === eaterId) eat(side.per100g, side.grams);
  return {
    kcal: exact(sum.kcal),
    proteinG: exact(sum.proteinG),
    carbsG: exact(sum.carbsG),
    fatG: exact(sum.fatG),
  };
}

/**
 * The food without nutrition on one plate, as missing_food() counts it. `parts` = how many parts and sides have some,
 * `grams` = all of it together, null = nobody can tell.
 */
export function missingOn(
  meal: PlannedPlates,
  eaterId: string,
  foods: MissingFoods,
): { parts: number; grams: number | null } {
  const parts = meal.portions.flatMap(({ position, grams, eaterId: who }) => {
    const part = meal.components.find((c) => c.position === position);
    if (who !== eaterId || !part || part.missingCount === 0) return [];
    const inRecipe = (foods.get(part.recipeComponentId ?? "") ?? [])
      .toSorted((a, b) => (b ?? 0) - (a ?? 0))
      .slice(0, part.missingCount);
    if (inRecipe.length < part.missingCount) return [null];
    const total = inRecipe.reduce<number>((sum, g) => sum + (g ?? 0), 0);
    return [(total * part.batchFactor * grams) / part.cookedG];
  });
  const sides = meal.sides
    .filter((side) => side.eaterId === eaterId && !side.hasNumbers)
    .map(({ grams }) => grams);
  const all = [...parts, ...sides];
  return {
    parts: all.length,
    grams: all.includes(null)
      ? null
      : all.reduce<number>((sum, g) => sum + (g ?? 0), 0),
  };
}

/** The one who sits there got food of this dish, all of it or another amount. */
const ATE_IT = new Set(["as_planned", "assumed", "changed"]);

/**
 * The plate of one person, or null: they are out, had something else, or get nothing of it. What is over or recorded wins over the plan.
 * `meal` is one of the meals of `day`: "at least" is decided for the whole day, as on the Nutrition page: a little basil at lunch and at dinner counts together.
 */
export function plateOf(
  eaterId: string,
  meal: PlannedPlates,
  day: Day,
  foods: MissingFoods,
): Plate | null {
  // Of a meal that is still to come day_slots() has a row as well, without numbers.
  const mine = day.known.filter(
    (row) =>
      row.eaterId === eaterId &&
      row.state !== "planned" &&
      row.state !== "none",
  );
  const eaten = mine.find(({ slot }) => slot === meal.slot);
  if (eaten && !ATE_IT.has(eaten.state)) return null;
  if (!meal.portions.some((p) => p.eaterId === eaterId && p.grams > 0))
    return null;
  const here = missingOn(meal, eaterId, foods);
  const missingG =
    day.missing
      .filter((row) => row.eaterId === eaterId)
      .reduce((sum, { grams }) => sum + (grams ?? SMALL_G), 0) +
    day.meals
      .filter(({ slot }) => !mine.some((row) => row.slot === slot))
      .reduce(
        (sum, m) => sum + (missingOn(m, eaterId, foods).grams ?? SMALL_G),
        0,
      );
  const numbers =
    eaten && eaten.kcal !== null && eaten.proteinG !== null
      ? {
          kcal: eaten.kcal,
          proteinG: eaten.proteinG,
          carbsG: eaten.carbsG,
          fatG: eaten.fatG,
        }
      : added(meal, eaterId);
  return {
    ...numbers,
    atLeast:
      missingG >= SMALL_G && (eaten ? eaten.missingCount : here.parts) > 0,
    sides: meal.sides
      .filter(
        (side) =>
          side.eaterId === eaterId &&
          (side.per100g.kcal * side.grams) / 100 >= 1,
      )
      .map(({ name }) => name),
  };
}
