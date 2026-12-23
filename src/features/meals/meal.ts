// A planned meal as this phone knows it: the whole stored plan, so that Undo can put back exactly what was there. Pure.
import { z } from "zod";
import { SLOTS, type Slot } from "@/domain/drafts";
import {
  IntakeEntry,
  MealGuess,
  type MealSeen,
  PlannedMealInput,
  type TableSeen,
  type TypedMeal,
} from "@/domain/plan";
import type { IsoDate } from "@/lib/dates";

/** A guess, or numbers that were typed in: what stands for a meal nobody planned here. */
export type EstimatedMeal = MealGuess | z.infer<typeof TypedMeal>;
/** What one person really ate, as recorded. Nobody has to record anything: no record means "as planned". */
export type EatenRecord = Pick<IntakeEntry, "eaterId" | "status" | "title"> & {
  /** The change that wrote it, see change_meal(). null = shown before it is saved. */
  change: string | null;
  note: string | null;
  items: {
    kind: "part" | "extra" | "estimate";
    name: string;
    productId: string | null;
    grams: number | null;
    kcal: number | null;
    /** The whole guess, so that Undo can record it again. */
    estimate: EstimatedMeal | null;
  }[];
};

export type Meal = {
  /** Everything save_plan() stores. `expected` is always null here; whoever writes fills it in. */
  plan: PlannedMealInput;
  status: MealSeen["status"];
  /** The last change of this meal that this phone has seen. null = shown before it is saved. */
  change: string | null;
  shortTitle: string | null;
  minutes: number | null;
  records: EatenRecord[];
};

/** The nested read that toMeal() understands. */
export const MEAL_COLUMNS =
  `id, date, slot, recipe_id, leftover_of, title, status, is_pinned, extra_servings, created_at, last_change,
  recipes (short_title, total_minutes),
  planned_meal_eaters (eater_id, status, estimate, planned_boosters (product_id, grams)),
  planned_components (recipe_component_id, position, name, role, batch_factor, cooked_g, cooked_g_measured,
    kcal, protein_g, carbs_g, fat_g, fiber_g, fiber_partial, missing_count, portions (eater_id, grams, is_locked)),
  intake_meals (eater_id, status, title, note, last_change,
    intake_items (position, kind, name, product_id, grams, kcal, protein_g, carbs_g, fat_g,
      kcal_low, kcal_high, protein_low, protein_high, source, missing_count))` as const;

const StoredGuess = z
  .object({
    name: z.string(),
    source: MealGuess.shape.source,
    kcal_low: z.number(),
    kcal: z.number(),
    kcal_high: z.number(),
    protein_low: z.number(),
    protein_g: z.number(),
    protein_high: z.number(),
    missing_count: z.number(),
  })
  .transform(
    (g): MealGuess => ({
      name: g.name,
      source: g.source,
      kcalLow: g.kcal_low,
      kcal: g.kcal,
      kcalHigh: g.kcal_high,
      proteinLow: g.protein_low,
      proteinG: g.protein_g,
      proteinHigh: g.protein_high,
      missingCount: g.missing_count,
    }),
  );
/** A stored guess, or null if there is none or it is not readable: then the meal counts as an ordinary one. */
export const guessOf = (json: unknown): MealGuess | null =>
  StoredGuess.nullable().catch(null).parse(json);

type Item = {
  position: number;
  kind: string;
  name: string;
  product_id: string | null;
  grams: number | null;
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  kcal_low: number | null;
  kcal_high: number | null;
  protein_low: number | null;
  protein_high: number | null;
  source: string | null;
  missing_count: number;
};
export type MealRow = {
  id: string;
  date: string;
  slot: string;
  recipe_id: string | null;
  leftover_of: string | null;
  title: string;
  status: string;
  is_pinned: boolean;
  extra_servings: number;
  last_change: string;
  recipes: { short_title: string | null; total_minutes: number | null } | null;
  planned_meal_eaters: {
    eater_id: string;
    status: string;
    estimate: unknown;
    planned_boosters: { product_id: string; grams: number }[];
  }[];
  planned_components: {
    recipe_component_id: string | null;
    position: number;
    name: string;
    role: string;
    batch_factor: number;
    cooked_g: number;
    cooked_g_measured: boolean;
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    fiber_partial: boolean;
    missing_count: number;
    portions: { eater_id: string; grams: number; is_locked: boolean }[];
  }[];
  intake_meals: {
    eater_id: string;
    status: string;
    title: string;
    note: string | null;
    last_change: string;
    intake_items: Item[];
  }[];
};

const estimateOf = (item: Item): EstimatedMeal | null => {
  if (item.kind !== "estimate" || item.kcal === null || item.protein_g === null)
    return null;
  if (item.source === "typed" || item.kcal_low === null)
    return {
      name: item.name,
      source: "typed",
      kcal: item.kcal,
      proteinG: item.protein_g,
      carbsG: item.carbs_g,
      fatG: item.fat_g,
    };
  return {
    name: item.name,
    source: item.source === "description" ? "description" : "size",
    kcalLow: item.kcal_low,
    kcal: item.kcal,
    kcalHigh: item.kcal_high ?? item.kcal,
    proteinLow: item.protein_low ?? item.protein_g,
    proteinG: item.protein_g,
    proteinHigh: item.protein_high ?? item.protein_g,
    missingCount: item.missing_count,
  };
};
const Kind = z.enum(["part", "extra", "estimate"]);

export function toMeal(row: MealRow): Meal {
  // A part whose recipe part was deleted meanwhile cannot be planned again; the rest of the meal can.
  const parts = row.planned_components
    .flatMap((part) =>
      part.recipe_component_id
        ? [{ ...part, recipeComponentId: part.recipe_component_id }]
        : [],
    )
    .sort((a, b) => a.position - b.position);
  return {
    plan: PlannedMealInput.parse({
      id: row.id,
      date: row.date,
      slot: row.slot,
      recipeId: row.recipe_id,
      title: row.title,
      leftoverOf: row.leftover_of,
      isPinned: row.is_pinned,
      extraServings: row.extra_servings,
      expected: null,
      eaters: row.planned_meal_eaters.map((eater) => ({
        eaterId: eater.eater_id,
        status: eater.status,
        estimate: guessOf(eater.estimate),
      })),
      components: parts.map((part) => ({
        recipeComponentId: part.recipeComponentId,
        position: part.position,
        name: part.name,
        role: part.role,
        batchFactor: part.batch_factor,
        cookedG: part.cooked_g,
        cookedGMeasured: part.cooked_g_measured,
        kcal: part.kcal,
        proteinG: part.protein_g,
        carbsG: part.carbs_g,
        fatG: part.fat_g,
        fiberG: part.fiber_g,
        fiberPartial: part.fiber_partial,
        missingCount: part.missing_count,
      })),
      portions: parts.flatMap((part) =>
        part.portions.map((portion) => ({
          position: part.position,
          eaterId: portion.eater_id,
          grams: portion.grams,
          isLocked: portion.is_locked,
        })),
      ),
      boosters: row.planned_meal_eaters.flatMap((eater) =>
        eater.planned_boosters.map((side) => ({
          eaterId: eater.eater_id,
          productId: side.product_id,
          grams: side.grams,
        })),
      ),
    }),
    status: z.enum(["planned", "cooked", "cancelled"]).parse(row.status),
    change: row.last_change,
    shortTitle: row.recipes?.short_title ?? null,
    minutes: row.recipes?.total_minutes ?? null,
    records: row.intake_meals.map((record) => ({
      eaterId: record.eater_id,
      change: record.last_change,
      status: IntakeEntry.shape.status.parse(record.status),
      title: record.title || null,
      note: record.note,
      items: [...record.intake_items]
        .sort((a, b) => a.position - b.position)
        .map((item) => ({
          kind: Kind.parse(item.kind),
          name: item.name,
          productId: item.product_id,
          grams: item.grams,
          kcal: item.kcal,
          estimate: estimateOf(item),
        })),
    })),
  };
}

/** p_expected: the meal as this phone shows it now. */
export const seen = ({ plan, status }: Meal): MealSeen => ({
  recipeId: plan.recipeId,
  title: plan.title,
  date: plan.date,
  slot: plan.slot,
  status,
});

/** "expected" of a whole meal that is written over this one. */
export const tableSeen = (meal: Meal): TableSeen => ({
  ...seen(meal),
  eating: meal.plan.eaters.flatMap((e) =>
    e.status === "eating" ? [e.eaterId] : [],
  ),
});

/** The name for a row. */
export const nameOf = (meal: Meal) => meal.shortTitle ?? meal.plan.title;

/** Title of a meal that nobody eats at home and that never had a dish. Rows say the same words when everybody leaves a dish. */
export const EATING_OUT = "Eating out";
export const isEveryoneOut = ({ plan, status }: Meal): boolean =>
  status === "cancelled" ||
  (plan.eaters.length > 0 && plan.eaters.every((e) => e.status === "away"));

/** The meal of this date and slot. A canceled one counts only if there is no other. */
export function mealAt(
  meals: Meal[],
  date: IsoDate,
  slot: Slot,
): Meal | undefined {
  const here = meals.filter(
    (m) => m.plan.date === date && m.plan.slot === slot,
  );
  return here.find((m) => m.status !== "cancelled") ?? here[0];
}

export const byTime = (a: Meal, b: Meal): number =>
  a.plan.date.localeCompare(b.plan.date) ||
  SLOTS.indexOf(a.plan.slot) - SLOTS.indexOf(b.plan.slot);

/** This meal, the meal whose leftovers it eats, and the meals that eat its leftovers. Undo has to put back all of them. */
export const linkedMeals = (meals: Meal[], meal: Meal): Meal[] => [
  meal,
  ...meals.filter(
    (m) =>
      m.plan.id === meal.plan.leftoverOf || m.plan.leftoverOf === meal.plan.id,
  ),
];
