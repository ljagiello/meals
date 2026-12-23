import type { IsoDate } from "@/lib/dates";
import type { createClient } from "@/lib/supabase/client";
import { loadUsual } from "./load-planning";
import { byTime, MEAL_COLUMNS, type Meal, toMeal } from "./meal";
import type { UsualMeal } from "./planner";

type Client = ReturnType<typeof createClient>;
export type MealList = { meals: Meal[] };
export type Coming = MealList & {
  usual: UsualMeal[];
  /** Without any recipe there is nothing to plan with. */
  hasRecipes: boolean;
};

export type Earlier = MealList & { since: IsoDate | null; hasMore: boolean };

/** Today and everything after it. */
export async function loadComing(
  supabase: Client,
  today: IsoDate,
): Promise<Coming> {
  const [meals, usual, recipes] = await Promise.all([
    supabase.from("planned_meals").select(MEAL_COLUMNS).gte("date", today),
    loadUsual(supabase),
    supabase.from("recipes").select("id").is("archived_at", null).limit(1),
  ]);
  if (meals.error) throw meals.error;
  if (recipes.error) throw recipes.error;
  return {
    meals: meals.data.map(toMeal).sort(byTime),
    usual,
    hasRecipes: recipes.data.length > 0,
  };
}

/** The meals of `since` to today, and whether there are older ones. Without older ones, `since` is the first day of all, null if there is none. */
export async function loadEarlier(
  supabase: Client,
  from: IsoDate,
  today: IsoDate,
): Promise<Earlier> {
  const [meals, older] = await Promise.all([
    supabase
      .from("planned_meals")
      .select(MEAL_COLUMNS)
      .gte("date", from)
      .lte("date", today),
    supabase.from("planned_meals").select("id").lt("date", from).limit(1),
  ]);
  if (meals.error) throw meals.error;
  if (older.error) throw older.error;
  const list = meals.data.map(toMeal).sort(byTime);
  const hasMore = older.data.length > 0;
  return {
    meals: list,
    since: hasMore ? from : (list[0]?.plan.date ?? null),
    hasMore,
  };
}

/** One meal with the meal it eats the leftovers of and the meals that eat its leftovers. */
export async function loadOne(supabase: Client, id: string): Promise<MealList> {
  const { data, error } = await supabase
    .from("planned_meals")
    .select(MEAL_COLUMNS)
    .or(`id.eq.${id},leftover_of.eq.${id}`);
  if (error) throw error;
  const source = data.find((row) => row.id === id)?.leftover_of;
  if (!source) return { meals: data.map(toMeal) };
  const before = await supabase
    .from("planned_meals")
    .select(MEAL_COLUMNS)
    .eq("id", source);
  if (before.error) throw before.error;
  return { meals: [...data, ...before.data].map(toMeal) };
}
