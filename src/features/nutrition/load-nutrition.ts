import "server-only";
import { loadHousehold } from "@/features/household/load-household";
import { addDays, type IsoDate } from "@/lib/dates";
import type { Eater } from "@/lib/household";
import { createClient } from "@/lib/supabase/server";
import { isDate, type Period, periodOf } from "./period";
import type { Day, Slot, Source } from "./summary";
import { daysMissingFood, USUAL_DAYS } from "./summary";
import type { TargetVersion } from "./targets";

type Query = { [key: string]: string | string[] | undefined };
const text = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : undefined;

/** Who and which days the address asks for. Anything that does not exist falls back to the signed-in person and the latest week. */
export async function readAddress(query: Query) {
  const { household, serverToday: today } = await loadHousehold();
  const { eaters, userId } = household;
  const person =
    eaters.find((eater) => eater.id === text(query.person)) ??
    eaters.find((eater) => eater.userId === userId) ??
    eaters[0];
  if (!person) throw new Error("The household has no people");
  const period = periodOf(
    { range: text(query.range), from: text(query.from) },
    today,
  );
  return { eaters, person, period, today };
}

const toTarget = (row: {
  effective_from: string;
  kcal_min: number;
  kcal_target: number;
  kcal_max: number | null;
  protein_g: number;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  review_on: string | null;
}): TargetVersion => ({
  from: row.effective_from,
  kcalMin: row.kcal_min,
  kcalTarget: row.kcal_target,
  kcalMax: row.kcal_max,
  proteinG: row.protein_g,
  carbsG: row.carbs_g,
  fatG: row.fat_g,
  fiberG: row.fiber_g,
  reviewOn: row.review_on,
});

/** Everything the page shows about one person. `days` reaches further back than the period, for the usual range. */
export async function loadNutrition(person: Eater, { from, to }: Period) {
  const supabase = await createClient();
  const whose = { p_eater_id: person.id };
  const [
    totals,
    slots,
    sources,
    missingFood,
    targets,
    missing,
    planned,
    eaten,
  ] = await Promise.all([
    supabase
      .rpc("day_totals", {
        p_from: addDays(to, 1 - USUAL_DAYS),
        p_to: to,
        ...whose,
      })
      .order("date"),
    supabase.rpc("day_slots", { p_from: from, p_to: to, ...whose }),
    supabase.rpc("protein_sources", { p_from: from, p_to: to, ...whose }),
    supabase.rpc("missing_food", { p_from: from, p_to: to, ...whose }),
    supabase.from("eater_targets").select().eq("eater_id", person.id),
    supabase
      .from("products")
      .select("id, name, recipe_ingredients(count)")
      .eq("nutrition_source", "missing")
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("planned_meal_eaters")
      .select("date")
      .eq("eater_id", person.id)
      .order("date")
      .limit(1),
    supabase
      .from("intake_meals")
      .select("date")
      .eq("eater_id", person.id)
      .order("date")
      .limit(1),
  ]);
  for (const { error } of [
    totals,
    slots,
    sources,
    missingFood,
    targets,
    missing,
    planned,
    eaten,
  ])
    if (error) throw error;

  // Only for the days that are shown: the usual range does not ask.
  const heavy = daysMissingFood(missingFood.data ?? []);
  const days = (totals.data ?? []).map(
    (row): Day => ({
      date: row.date,
      kcal: row.kcal,
      proteinG: row.protein_g,
      carbsG: row.total_carbs_g,
      fatG: row.fat_g,
      proteinLow: row.protein_low,
      proteinHigh: row.protein_high,
      estimated: row.estimated > 0,
      atLeast: row.unknown > 0 || heavy.has(row.date),
      fiberPartial: row.fiber_partial,
    }),
  );
  const first = [...(planned.data ?? []), ...(eaten.data ?? [])]
    .map(({ date }) => date)
    .sort()[0];
  return {
    days,
    shown: days.filter((day) => day.date >= from),
    slots: (slots.data ?? []).map(
      (row): Slot => ({
        state: row.state,
        estimated: row.is_estimate,
        kcal: row.kcal,
      }),
    ),
    sources: (sources.data ?? []).map(
      (row): Source => ({
        kind:
          row.kind === "food" || row.kind === "dish" ? row.kind : "elsewhere",
        name: row.name,
        proteinG: row.protein_g,
      }),
    ),
    targets: (targets.data ?? []).map(toTarget),
    /** Foods the recipes use come first: they are the ones that can make a day "at least". */
    foodsWithoutNutrition: (missing.data ?? [])
      .map(({ id, name, recipe_ingredients: used }) => ({
        id,
        name,
        uses: used[0]?.count ?? 0,
      }))
      .sort((a, b) => b.uses - a.uses),
    firstDate: first ?? null,
  };
}

/** One meal on the page of a day. null = unknown. */
export type DayMeal = {
  slot: string;
  mealId: string | null;
  state: string;
  title: string;
  estimated: boolean;
  atLeast: boolean;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  kcalLow: number | null;
  kcalHigh: number | null;
  proteinLow: number | null;
  proteinHigh: number | null;
};

export type DayTotal = Pick<
  DayMeal,
  | "atLeast"
  | "estimated"
  | "kcal"
  | "proteinG"
  | "carbsG"
  | "fatG"
  | "proteinLow"
  | "proteinHigh"
> & { fiberPartial: boolean };

/** For a recorded meal that nobody had planned. */
const SLOT_NAMES: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/** One past day of one person, or null if the address names no past day. */
export async function loadDay(
  person: Eater,
  date: string,
  today: IsoDate,
): Promise<{ meals: DayMeal[]; total: DayTotal } | null> {
  if (!isDate(date) || date >= today) return null;
  const supabase = await createClient();
  const range = { p_from: date, p_to: date, p_eater_id: person.id };
  const [slots, totals, missingFood, dishes] = await Promise.all([
    supabase.rpc("day_slots", range),
    supabase.rpc("day_totals", range).single(),
    supabase.rpc("missing_food", range),
    supabase
      .from("planned_meals")
      .select("id, title, recipes (short_title)")
      .eq("date", date),
  ]);
  for (const { error } of [slots, totals, missingFood, dishes])
    if (error) throw error;
  if (!totals.data) return null;
  const canMatter = daysMissingFood(missingFood.data ?? []).size > 0;
  const dishOf = new Map(dishes.data?.map((dish) => [dish.id, dish]));
  const order = ["breakfast", "lunch", "dinner"];
  const meals = (slots.data ?? [])
    .filter(({ state }) => state !== "none")
    .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot))
    .map((row): DayMeal => {
      const dish = dishOf.get(row.planned_meal_id);
      // The short name, as in every list. A record can carry another name: that is what was eaten.
      const shortName = dish?.recipes?.short_title ?? dish?.title;
      const isDish = !row.title || row.title === dish?.title;
      const wasElsewhere = row.state === "away" || row.state === "elsewhere";
      // For somebody who ate elsewhere, the dish of the others would be the wrong name.
      const title = wasElsewhere
        ? isDish
          ? "Elsewhere"
          : row.title
        : isDish
          ? shortName || SLOT_NAMES[row.slot] || row.slot
          : row.title;
      return {
        slot: row.slot,
        mealId: row.planned_meal_id,
        state: row.state,
        title,
        estimated: row.is_estimate,
        atLeast: canMatter && row.missing_count > 0,
        kcal: row.kcal,
        proteinG: row.protein_g,
        carbsG: row.total_carbs_g,
        fatG: row.fat_g,
        kcalLow: row.kcal_low,
        kcalHigh: row.kcal_high,
        proteinLow: row.protein_low,
        proteinHigh: row.protein_high,
      };
    });
  const { data: total } = totals;
  return {
    meals,
    total: {
      kcal: total.kcal,
      proteinG: total.protein_g,
      carbsG: total.total_carbs_g,
      fatG: total.fat_g,
      proteinLow: total.protein_low,
      proteinHigh: total.protein_high,
      estimated: total.estimated > 0,
      atLeast: total.unknown > 0 || canMatter,
      fiberPartial: total.fiber_partial,
    },
  };
}

/** Every version of everybody's targets, for "What the planner uses". */
export async function loadTargets() {
  const { household, serverToday: today } = await loadHousehold();
  const supabase = await createClient();
  const { data, error } = await supabase.from("eater_targets").select();
  if (error) throw error;
  return {
    today,
    people: household.eaters.map((eater) => ({
      ...eater,
      versions: data
        .filter((row) => row.eater_id === eater.id)
        .map((row) => toTarget(row)),
    })),
  };
}
