import { queryOptions } from "@tanstack/react-query";
import { MeasureUnit, SLOTS, Slot } from "@/domain/drafts";
import type { IsoDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { onePieceG, type PlatePart, type PlateSide } from "./plates";

/** One planned meal as the kitchen needs it: how much to cook, and what goes on which plate. */
export type PlannedMeal = {
  id: string;
  date: IsoDate;
  slot: Slot;
  title: string;
  isCanceled: boolean;
  /** Somebody has recorded eating it. */
  isEaten: boolean;
  /** The meal whose leftovers it is: its food is cooked and bought with that one. */
  leftoverOf: { date: IsoDate; slot: Slot } | null;
  recipeId: string | null;
  /** Who eats at home. */
  eaterIds: string[];
  parts: PlatePart[];
  sides: PlateSide[];
};

const MEAL = `id, date, slot, status, title, recipe_id, pot:leftover_of (date, slot),
  planned_meal_eaters (eater_id, status,
    planned_boosters (grams, products (id, name, piece_g, density_g_per_ml, product_measures (unit, grams)))),
  planned_components (id, position, name, recipe_component_id, batch_factor, cooked_g, cooked_g_measured,
    portions (eater_id, grams),
    recipe_components (cooked_weight_g, recipe_ingredients (quantity, unit, grams)))`;

const select = () =>
  createClient()
    .from("planned_meals")
    .select(MEAL)
    .order("position", { referencedTable: "planned_components" });
type Row = NonNullable<Awaited<ReturnType<typeof select>>["data"]>[number];

function plannedMeal(data: Row): PlannedMeal {
  const eating = data.planned_meal_eaters.filter(
    ({ status }) => status === "eating",
  );
  return {
    id: data.id,
    date: data.date,
    slot: Slot.parse(data.slot),
    title: data.title,
    isCanceled: data.status === "cancelled",
    isEaten: data.status === "cooked",
    leftoverOf: data.pot && {
      date: data.pot.date,
      slot: Slot.parse(data.pot.slot),
    },
    recipeId: data.recipe_id,
    eaterIds: eating.map(({ eater_id }) => eater_id),
    parts: data.planned_components.map((part) => ({
      id: part.id,
      recipePartId: part.recipe_component_id,
      name: part.name,
      factor: part.batch_factor,
      cookedG: part.cooked_g,
      isWeighed: part.cooked_g_measured,
      rememberedG: part.recipe_components?.cooked_weight_g ?? null,
      pieceG: onePieceG(
        part.recipe_components?.recipe_ingredients ?? [],
        part.batch_factor,
        part.cooked_g,
      ),
      grams: Object.fromEntries(
        part.portions.map(({ eater_id, grams }) => [eater_id, grams]),
      ),
    })),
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
    queryFn: async () => {
      const { data, error } = await select().eq("id", id).maybeSingle();
      if (error) throw error;
      return data && plannedMeal(data);
    },
  });

const inOrder = (a: PlannedMeal, b: PlannedMeal) =>
  a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot);

/** The planned meals with this dish from today on, in their order. Not those where everybody eats out. */
export const mealsWithDishQuery = (recipeId: string, today: IsoDate) =>
  queryOptions({
    queryKey: ["meals", "to serve", "dish", recipeId, today],
    queryFn: async () => {
      const { data, error } = await select()
        .eq("recipe_id", recipeId)
        .gte("date", today)
        .neq("status", "cancelled");
      if (error) throw error;
      return data
        .map(plannedMeal)
        .filter(({ eaterIds }) => eaterIds.length > 0)
        .toSorted(inOrder);
    },
  });

/** What tells the other phone about a new plan. */
export const MEAL_TABLES = ["planned_meals", "planned_meal_eaters"] as const;
