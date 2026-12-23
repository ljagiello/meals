// New portions for meals that are planned already: after new targets, or after a recipe was changed. Dishes, sides, people and leftover links stay. Pure.
import { buildMeal } from "@/domain/build-meal";
import { PlannedMealInput } from "@/domain/plan";
import type { IsoDate } from "@/lib/dates";
import { isOver } from "./days";
import { byTime, isEveryoneOut, type Meal, tableSeen } from "./meal";
import {
  dinersFor,
  dishOf,
  type Planning,
  type Situation,
  sidesFor,
} from "./planner";

/** Nobody ate it, weighed it or set a portion by hand, and it is still ahead. */
const isStillAPlan = (
  { plan, status }: Meal,
  today: IsoDate,
  hour: number,
): boolean =>
  status === "planned" &&
  !plan.components.some((part) => part.cookedGMeasured) &&
  !plan.portions.some((portion) => portion.isLocked) &&
  (plan.date > today || (plan.date === today && !isOver(plan.slot, hour)));

/** What the database keeps of a plan, to see whether there is anything to write. */
const amounts = (plan: PlannedMealInput): string =>
  JSON.stringify([
    plan.components
      .map((c) => [
        c.position,
        c.recipeComponentId,
        c.name,
        c.role,
        c.cookedG.toFixed(1),
        c.batchFactor.toFixed(3), // the same food can be a smaller part of a bigger recipe
        c.kcal.toFixed(0),
        c.proteinG.toFixed(0),
        c.missingCount,
      ])
      .sort(),
    plan.portions
      .map((p) => [p.position, p.eaterId, p.grams.toFixed(1)])
      .sort(),
  ]);

/** The meals whose amounts change, ready for resize_meals(). The same input always gives the same portions. */
export function resized(
  planning: Planning,
  { eaters, meals }: Pick<Situation, "eaters" | "meals">,
  {
    today,
    hour,
    recipeId,
  }: { today: IsoDate; hour: number; recipeId?: string },
): PlannedMealInput[] {
  const isFree = (meal: Meal) =>
    isStillAPlan(meal, today, hour) &&
    !isEveryoneOut(meal) &&
    dishOf(planning, meal.plan.recipeId) !== undefined;
  const chosen = meals
    .filter((meal) => {
      if (recipeId && meal.plan.recipeId !== recipeId) return false;
      if (!isFree(meal)) return false;
      if (!meal.plan.leftoverOf) return true;
      // Leftovers of a pot that is cooked already: there is only what there is.
      const pot = meals.find((m) => m.plan.id === meal.plan.leftoverOf);
      return pot !== undefined && isFree(pot);
    })
    .sort(byTime);
  const isChosen = (date: IsoDate, slot: string, eaterId: string) =>
    chosen.some(
      ({ plan }) =>
        plan.date === date &&
        plan.slot === slot &&
        plan.eaters.some((e) => e.eaterId === eaterId && e.status === "eating"),
    );
  // As in planOpen(): every plate is sized with the meals before it in mind, and those still to come count as open. Their old portions must
  // not matter, or a second run would give other numbers than the first.
  const known: Planning = {
    ...planning,
    daySlots: planning.daySlots.filter(
      (row) => row.kcal !== null || !isChosen(row.date, row.slot, row.eaterId),
    ),
  };
  const others = meals
    .filter((meal) => !chosen.includes(meal) && !isEveryoneOut(meal))
    .map((meal) => meal.plan);
  const made: PlannedMealInput[] = [];
  for (const meal of chosen) {
    const { plan } = meal;
    const dish = dishOf(planning, plan.recipeId);
    if (!dish) continue;
    const seats = plan.eaters.map((e) => ({
      eaterId: e.eaterId,
      away: e.status === "away",
      estimate: e.estimate,
    }));
    made.push(
      buildMeal({
        id: plan.id,
        date: plan.date,
        slot: plan.slot,
        recipe: dish.recipe,
        diners: dinersFor(known, eaters, plan.date, plan.slot, seats, [
          ...others,
          ...made,
        ]).map((diner) => ({
          ...diner,
          sides: plan.boosters
            .filter((side) => side.eaterId === diner.eaterId)
            .map(({ productId, grams }) => ({
              productId,
              grams,
              per100g: planning.sides.find((s) => s.productId === productId)
                ?.per100g ?? { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
            })),
        })),
        boosters: sidesFor(planning, seats, plan.date),
        expected: tableSeen(meal),
        leftoverOf: plan.leftoverOf,
        // Leftovers for a planned meal are added below, as much as that meal needs.
        extraServings: meals.some((m) => m.plan.leftoverOf === plan.id)
          ? 0
          : plan.extraServings,
        isPinned: plan.isPinned,
      }),
    );
  }
  const now = (meal: Meal) =>
    made.find((plan) => plan.id === meal.plan.id) ?? meal.plan;
  return made.flatMap((plan) => {
    const before = chosen.find((meal) => meal.plan.id === plan.id);
    if (!before) return [];
    const eatLeftovers = meals.filter(
      (m) => m.plan.leftoverOf === plan.id && !isEveryoneOut(m),
    );
    const whole: PlannedMealInput = {
      ...plan,
      extraServings: before.plan.extraServings,
      components: plan.components.map((part) => {
        const cookedG = eatLeftovers.reduce(
          (sum, m) =>
            sum +
            (now(m).components.find(
              (c) => c.recipeComponentId === part.recipeComponentId,
            )?.cookedG ?? 0),
          part.cookedG,
        );
        return {
          ...part,
          cookedG,
          batchFactor: (part.batchFactor * cookedG) / part.cookedG,
        };
      }),
    };
    return amounts(whole) === amounts(before.plan)
      ? []
      : [PlannedMealInput.parse(whole)];
  });
}
