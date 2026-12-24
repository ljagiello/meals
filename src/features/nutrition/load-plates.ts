import { Slot } from "@/domain/drafts";
import type { IsoDate } from "@/lib/dates";
import type { createClient } from "@/lib/supabase/client";
import type { Day, MissingFoods, PlannedPlates } from "./plates";

type Client = ReturnType<typeof createClient>;
/** What plateOf() needs to know about one day. */
export type DayOfPlates = Omit<Day, "meals"> & {
  meals: (PlannedPlates & { id: string; recipeId: string | null })[];
  foods: MissingFoods;
  /** Of the foods the planner can put beside a dish. It does not know their fiber itself. */
  sideFiber: Map<string, number | null>;
};

/** What day_slots() and missing_food() really answer: the generated types say that nothing is ever null. */
type SlotRow = {
  eater_id: string;
  slot: string;
  state: string;
  kcal: number | null;
  protein_g: number | null;
  total_carbs_g: number | null;
  fat_g: number | null;
  missing_count: number;
};
type MissingRow = { eater_id: string; slot: string; grams: number | null };

/** The plates of one day, with the numbers each food had when it was planned: the Nutrition page counts with the same ones. */
export async function loadDayOfPlates(
  supabase: Client,
  date: IsoDate,
): Promise<DayOfPlates> {
  const [meals, known, missing, foods, sides] = await Promise.all([
    supabase
      .from("planned_meals")
      .select(
        `id, slot, recipe_id,
         planned_meal_eaters (eater_id,
           planned_boosters (grams, kcal, protein_g, carbs_g, fat_g, fiber_g, products (name, kcal))),
         planned_components (recipe_component_id, position, batch_factor, cooked_g,
           kcal, protein_g, carbs_g, fat_g, fiber_g, missing_count, portions (eater_id, grams))`,
      )
      .eq("date", date)
      .neq("status", "cancelled")
      .throwOnError(),
    supabase.rpc("day_slots", { p_from: date, p_to: date }).throwOnError(),
    supabase.rpc("missing_food", { p_from: date, p_to: date }).throwOnError(),
    supabase
      .from("recipe_ingredients")
      .select("component_id, grams, products!inner (nutrition_source)")
      .eq("products.nutrition_source", "missing")
      .throwOnError(),
    supabase
      .from("products")
      .select("id, fiber_g")
      .not("booster_g", "is", null)
      .throwOnError(),
  ]);
  const inRecipes: MissingFoods = new Map();
  for (const { component_id, grams } of foods.data)
    inRecipes.set(component_id, [
      ...(inRecipes.get(component_id) ?? []),
      grams,
    ]);
  return {
    meals: meals.data.map((meal) => ({
      id: meal.id,
      recipeId: meal.recipe_id,
      slot: Slot.parse(meal.slot),
      components: meal.planned_components.map((part) => ({
        position: part.position,
        recipeComponentId: part.recipe_component_id,
        batchFactor: part.batch_factor,
        cookedG: part.cooked_g,
        kcal: part.kcal,
        proteinG: part.protein_g,
        carbsG: part.carbs_g,
        fatG: part.fat_g,
        fiberG: part.fiber_g,
        missingCount: part.missing_count,
      })),
      portions: meal.planned_components.flatMap(({ position, portions }) =>
        portions.map((p) => ({
          position,
          eaterId: p.eater_id,
          grams: p.grams,
        })),
      ),
      sides: meal.planned_meal_eaters.flatMap(
        ({ eater_id, planned_boosters }) =>
          planned_boosters.map((side) => ({
            eaterId: eater_id,
            name: side.products.name,
            grams: side.grams,
            per100g: {
              kcal: side.kcal,
              proteinG: side.protein_g,
              carbsG: side.carbs_g,
              fatG: side.fat_g,
              fiberG: side.fiber_g,
            },
            hasNumbers: side.products.kcal !== null,
          })),
      ),
    })),
    known: known.data.map((row: SlotRow) => ({
      eaterId: row.eater_id,
      slot: Slot.parse(row.slot),
      state: row.state,
      kcal: row.kcal,
      proteinG: row.protein_g,
      carbsG: row.total_carbs_g,
      fatG: row.fat_g,
      missingCount: row.missing_count,
    })),
    missing: missing.data.map((row: MissingRow) => ({
      eaterId: row.eater_id,
      slot: Slot.parse(row.slot),
      grams: row.grams,
    })),
    foods: inRecipes,
    sideFiber: new Map(sides.data.map((food) => [food.id, food.fiber_g])),
  };
}
