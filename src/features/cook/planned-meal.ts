import { queryOptions } from "@tanstack/react-query";
import { MeasureUnit, Slot } from "@/domain/drafts";
import type { IsoDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import type { PlatePart, PlateSide } from "./plates";

/** One planned meal as the kitchen needs it: how much to cook, and what goes on which plate. */
export type PlannedMeal = {
  id: string;
  date: IsoDate;
  slot: Slot;
  title: string;
  isCanceled: boolean;
  recipeId: string | null;
  /** Who eats at home. */
  eaterIds: string[];
  parts: PlatePart[];
  sides: PlateSide[];
};

const MEAL = `id, date, slot, status, title, recipe_id,
  planned_meal_eaters (eater_id, status,
    planned_boosters (grams, products (id, name, piece_g, density_g_per_ml, product_measures (unit, grams)))),
  planned_components (id, position, name, recipe_component_id, batch_factor, cooked_g, cooked_g_measured,
    portions (eater_id, grams),
    recipe_components (cooked_weight_g, recipe_ingredients (grams, unit, products (piece_g))))`;

async function fetchMeal(
  where: { id: string } | { date: IsoDate; slot: Slot },
): Promise<PlannedMeal | null> {
  const meals = createClient().from("planned_meals").select(MEAL);
  const { data, error } = await ("id" in where
    ? meals.eq("id", where.id)
    : meals
        .eq("date", where.date)
        .eq("slot", where.slot)
        .neq("status", "cancelled")
  )
    .order("position", { referencedTable: "planned_components" })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const eating = data.planned_meal_eaters.filter(
    ({ status }) => status === "eating",
  );
  return {
    id: data.id,
    date: data.date,
    slot: Slot.parse(data.slot),
    title: data.title,
    isCanceled: data.status === "cancelled",
    recipeId: data.recipe_id,
    eaterIds: eating.map(({ eater_id }) => eater_id),
    parts: data.planned_components.map((part) => {
      const lines = part.recipe_components?.recipe_ingredients ?? [];
      const only = lines.length === 1 ? lines[0] : undefined;
      const pieceG = only?.unit === "piece" ? only.products.piece_g : null;
      const rawG = (only?.grams ?? 0) * part.batch_factor;
      return {
        id: part.id,
        recipePartId: part.recipe_component_id,
        name: part.name,
        factor: part.batch_factor,
        cookedG: part.cooked_g,
        isWeighed: part.cooked_g_measured,
        rememberedG: part.recipe_components?.cooked_weight_g ?? null,
        pieceG: pieceG && rawG > 0 ? (pieceG * part.cooked_g) / rawG : null,
        grams: Object.fromEntries(
          part.portions.map(({ eater_id, grams }) => [eater_id, grams]),
        ),
      };
    }),
    sides: eating.flatMap(({ eater_id, planned_boosters }) =>
      planned_boosters.map(({ grams, products }) => ({
        eaterId: eater_id,
        grams,
        food: {
          id: products.id,
          name: products.name,
          pieceG: products.piece_g,
          densityGPerMl: products.density_g_per_ml,
          measures: products.product_measures.map(({ unit, grams }) => ({
            unit: MeasureUnit.parse(unit),
            grams,
          })),
        },
      })),
    ),
  };
}

export const mealQuery = (id: string) =>
  queryOptions({
    queryKey: ["meals", "to serve", id],
    queryFn: () => fetchMeal({ id }),
  });

/** Tonight's dinner; null if nothing is planned or everybody eats out. */
export const tonightQuery = (today: IsoDate) =>
  queryOptions({
    queryKey: ["meals", "to serve", "tonight", today],
    queryFn: () => fetchMeal({ date: today, slot: "dinner" }),
  });

/** What tells the other phone about a new plan. */
export const MEAL_TABLES = ["planned_meals", "planned_meal_eaters"] as const;
