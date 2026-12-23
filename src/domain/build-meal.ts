// One recipe + the people who eat it -> the planned meal that save_plan() and replace_meal() store. Pure.
import type { ComponentRole, Slot } from "./drafts.ts";
import type { MealGuess, PlannedMealInput, TableSeen } from "./plan.ts";
import {
  add,
  type Booster,
  cookAmount,
  type Eater,
  type Macros,
  macrosOf,
  type PlanComponent,
  portionFor,
  withSide,
} from "./portioning.ts";

/** One row of the view component_nutrition, plus the weight of one piece for food served whole. */
export type RecipePart = {
  recipeComponentId: string;
  name: string;
  role: ComponentRole;
  /** The whole recipe, cooked. */
  cookedG: number;
  /** The recipe knows its cooked weight. This says nothing about the pot of a meal that is still to be cooked. */
  cookedGMeasured: boolean;
  totals: Macros & { fiberG: number };
  fiberPartial: boolean;
  missingCount: number;
  /** Share of this part's weight, 0 to 1, that comes from food without nutrition. */
  unknownShare?: number;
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
  /** Sides that are planned already and stay as they are; the dish is sized around them. Without it the planner chooses. */
  sides?: { productId: string; grams: number; per100g: Macros }[];
};

/** Grams as the database keeps them, so that nothing changes when a meal is read back and saved again. */
const tenth = (grams: number): number => Math.round(grams * 10) / 10;

type Plate = {
  eaterId: string;
  grams: Record<string, number>;
  /** Product -> grams. */
  sides: Map<string, number>;
};

/** Used for a person or a dish that has no numbers to size by: an ordinary serving for everyone. */
const ordinary = (parts: PlanComponent[]): Record<string, number> =>
  Object.fromEntries(
    parts.map((part) => [
      part.id,
      part.servingG >= 5 ? Math.round(part.servingG) : tenth(part.servingG),
    ]),
  );

/** Food without nutrition above this share of a part: its calories are too low to size a plate by. A few basil leaves are not. */
const MAX_UNKNOWN_SHARE = 0.1;
/** No food has more in 100 g. */
const MAX_KCAL = 950;

const isAmount = (n: number): boolean => Number.isFinite(n) && n > 0;
/** A part without a weight, such as "salt, to taste", cannot be put on a plate. The recipe keeps it; the plan leaves it out. */
const weighable = (recipe: PlanRecipe): RecipePart[] =>
  isAmount(recipe.servings)
    ? recipe.parts.filter(
        (part) => part.cookedG >= 1 && Number.isFinite(part.cookedG),
      )
    : [];

export function planParts(recipe: PlanRecipe): PlanComponent[] {
  return weighable(recipe).map((part) => ({
    id: part.recipeComponentId,
    name: part.name,
    role: part.role,
    per100g: macrosOf(part.totals, 1e4 / part.cookedG),
    servingG: part.cookedG / recipe.servings,
    pieceG: part.pieceG !== null && isAmount(part.pieceG) ? part.pieceG : null,
  }));
}

/**
 * Can plates be sized by calories? The parts that grow and shrink with a person need numbers. A dish that is only salad or sauce needs
 * them too, or everybody would get sides on top until the plate "reaches" its calories. Food without nutrition must never block a plan.
 */
function isMeasurable(recipe: PlanRecipe): boolean {
  const parts = weighable(recipe);
  const scaled = parts.filter((p) => p.role !== "veg" && p.role !== "sauce");
  const deciding = scaled.length > 0 ? scaled : parts;
  return (
    deciding.length > 0 &&
    deciding.every(
      (part) =>
        isAmount(part.totals.kcal) &&
        (part.totals.kcal * 100) / part.cookedG <= MAX_KCAL &&
        (part.unknownShare ?? 0) <= MAX_UNKNOWN_SHARE,
    )
  );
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
  expected: TableSeen | null;
  leftoverOf?: string | null;
  extraServings?: number;
  isPinned?: boolean;
}): PlannedMealInput {
  const { recipe, slot, extraServings = 0 } = input;
  const parts = planParts(recipe);
  const measurable = isMeasurable(recipe);
  const plates = input.diners
    .filter((diner) => !diner.away)
    .map(({ eaterId, sizing, sides: planned }): Plate => {
      const kept = new Map(planned?.map((s) => [s.productId, s.grams]));
      if (!sizing || !measurable)
        return { eaterId, grams: ordinary(parts), sides: kept };
      const plate = withSide(
        parts,
        { id: eaterId, ...sizing },
        slot,
        input.boosters,
      );
      // The same food can be added for the calories and again for the protein: one entry per food, the database keeps one row.
      const sides = new Map<string, number>();
      for (const { productId, grams } of [
        ...plate.floorAdditions,
        ...(plate.side ? [plate.side] : []),
      ])
        sides.set(productId, (sides.get(productId) ?? 0) + grams);
      const isSame =
        sides.size === kept.size &&
        [...sides].every(([id, grams]) => kept.get(id) === grams);
      if (!planned || isSame) return { eaterId, grams: plate.grams, sides };
      // What the sides bring is taken off this meal, as if it had been eaten before.
      const brings = planned.reduce(
        (sum, side) => add(sum, macrosOf(side.per100g, side.grams)),
        { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
      );
      const around = portionFor(
        parts,
        {
          id: eaterId,
          ...sizing,
          otherMeals: [...sizing.otherMeals, { slot, macros: brings }],
        },
        slot,
        [],
      );
      return { eaterId, grams: around.grams, sides: kept };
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
    components: weighable(recipe).flatMap((part, position) => {
      const plan = parts[position];
      if (!plan) return [];
      const amount = cookAmount(
        plan,
        part.cookedG,
        plates.map(({ grams }) => ({ grams })),
        extraServings,
      );
      // Everybody is away, and no leftovers are wanted: the meal is stored as if one serving were cooked.
      const cookedG = tenth(amount.cookedG || plan.servingG);
      return {
        recipeComponentId: part.recipeComponentId,
        position,
        name: part.name,
        role: part.role,
        batchFactor: cookedG / part.cookedG,
        cookedG,
        cookedGMeasured: false,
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
        grams: tenth(grams[part.id] ?? 0),
        isLocked: false,
      })),
    ),
    boosters: plates.flatMap(({ eaterId, sides }) =>
      [...sides].map(([productId, grams]) => ({ eaterId, productId, grams })),
    ),
  };
}
