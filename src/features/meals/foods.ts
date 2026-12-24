// What a dish is made of and what has to be bought for it, as the meal screens say it. Decided in src/domain/needs.ts. Pure.
import { type MealUse, madeOf, type Need } from "@/domain/needs";
import { homeRemark, type RecipeRow } from "@/features/recipes/recipe-list";
import type { Meal } from "./meal";

type Needs = { uses: MealUse[]; byMeal: Map<string, Need[]> };
export type Foods = {
  /** "Ground beef, corn tortillas, avocados" */
  madeOf: string;
  /** "all at home", "3 to buy", or nothing if nobody can say. */
  remark: string | undefined;
};

/**
 * "11 to buy" for a planned meal. Nothing for leftovers and for what is eaten, and nothing as long as the foods are still those of the dish
 * that was there before: the meal keeps its id when it gets another one.
 */
export function remarkOf(
  { plan }: Meal,
  needs: Needs | undefined,
): string | undefined {
  const isThisDish = needs?.uses.some(
    ({ mealId, recipeId }) =>
      mealId === plan.id && recipeId === (plan.recipeId ?? null),
  );
  return isThisDish ? homeRemark(needs?.byMeal.get(plan.id) ?? []) : undefined;
}

/** For every saved recipe, by its id. `rows` = as if this meal took nothing out of the kitchen; its own dish is asked for as it is planned. */
export const foodsOf = (
  rows: RecipeRow[],
  needs: Needs | undefined,
  meal: Meal | null,
): Map<string, Foods> =>
  new Map(
    rows.map((row) => [
      row.id,
      {
        madeOf: madeOf(row.needs),
        remark:
          meal && row.id === meal.plan.recipeId
            ? remarkOf(meal, needs)
            : homeRemark(row.needs),
      },
    ]),
  );
