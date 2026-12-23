// One recipe + the people who eat it -> the planned meal that save_plan() and replace_meal() store. Pure.
import type { ComponentRole, Slot } from "./drafts.ts";
import type { MealGuess, MealSeen, PlannedMealInput } from "./plan.ts";
import {
  type Booster,
  type BoosterSuggestion,
  cookAmount,
  type Eater,
  type Macros,
  macrosOf,
  type PlanComponent,
  withSide,
} from "./portioning.ts";

/** One row of the view component_nutrition, plus the weight of one piece for food served whole. */
export type RecipePart = {
  recipeComponentId: string;
  name: string;
  role: ComponentRole;
  /** The whole recipe, cooked. */
  cookedG: number;
  cookedGMeasured: boolean;
  totals: Macros & { fiberG: number };
  fiberPartial: boolean;
  missingCount: number;
  pieceG: number | null;
};
export type PlanRecipe = {
  id: string;
  title: string;
  servings: number;
  parts: RecipePart[];
};
/** `sizing: null` = no targets yet, so this person gets one ordinary serving. */
export type Diner = {
  eaterId: string;
  away: boolean;
  estimate: MealGuess | null;
  sizing: Omit<Eater, "id"> | null;
};

/** Used for a person or a dish that has no numbers to size by: an ordinary serving for everyone. */
const ordinary = (parts: PlanComponent[]): Record<string, number> =>
  Object.fromEntries(parts.map((part) => [part.id, Math.round(part.servingG)]));

export function planParts(recipe: PlanRecipe): PlanComponent[] {
  return recipe.parts.map((part) => ({
    id: part.recipeComponentId,
    name: part.name,
    role: part.role,
    per100g: macrosOf(part.totals, 1e4 / part.cookedG),
    servingG: part.cookedG / recipe.servings,
    pieceG: part.pieceG,
  }));
}

export function buildMeal(input: {
  id: string;
  date: string;
  slot: Slot;
  recipe: PlanRecipe;
  diners: Diner[];
  /** Ordinary sides the household has, such as milk or yogurt. */
  boosters: Booster[];
  /** The meal as the screen shows it; null for a new one. */
  expected: MealSeen | null;
  leftoverOf?: string | null;
  extraServings?: number;
  isPinned?: boolean;
}): PlannedMealInput {
  const { recipe, slot, extraServings = 0 } = input;
  const parts = planParts(recipe);
  // Without calories there is nothing to scale by. Food without nutrition must never block a plan.
  const measurable = parts.every((part) => part.per100g.kcal > 0);
  const plates = input.diners
    .filter((diner) => !diner.away)
    .map(({ eaterId, sizing }) => {
      if (!sizing || !measurable)
        return { eaterId, grams: ordinary(parts), sides: [] };
      const plate = withSide(
        parts,
        { id: eaterId, ...sizing },
        slot,
        input.boosters,
      );
      const sides: BoosterSuggestion[] = [
        ...plate.floorAdditions,
        ...(plate.side ? [plate.side] : []),
      ];
      return { eaterId, grams: plate.grams, sides };
    });

  return {
    id: input.id,
    date: input.date,
    slot,
    recipeId: recipe.id,
    title: recipe.title,
    leftoverOf: input.leftoverOf ?? null,
    isPinned: input.isPinned ?? false,
    extraServings,
    expected: input.expected,
    eaters: input.diners.map((diner) => ({
      eaterId: diner.eaterId,
      status: diner.away ? "away" : "eating",
      estimate: diner.away ? diner.estimate : null,
    })),
    components: recipe.parts.flatMap((part, position) => {
      const plan = parts[position];
      if (!plan) return [];
      const amount = cookAmount(
        plan,
        part.cookedG,
        plates.map(({ grams }) => ({ grams })),
        extraServings,
      );
      // Everybody is away, and no leftovers are wanted: the meal is stored as if one serving were cooked.
      const cookedG = amount.cookedG || plan.servingG;
      return {
        recipeComponentId: part.recipeComponentId,
        position,
        name: part.name,
        role: part.role,
        batchFactor: cookedG / part.cookedG,
        cookedG,
        cookedGMeasured: part.cookedGMeasured,
        ...plan.per100g,
        fiberG: (part.totals.fiberG * 100) / part.cookedG,
        fiberPartial: part.fiberPartial,
        missingCount: part.missingCount,
      };
    }),
    portions: plates.flatMap(({ eaterId, grams }) =>
      parts.map((part, position) => ({
        position,
        eaterId,
        grams: grams[part.id] ?? 0,
        isLocked: false,
      })),
    ),
    boosters: plates.flatMap(({ eaterId, sides }) =>
      sides.map(({ productId, grams }) => ({ eaterId, productId, grams })),
    ),
  };
}
