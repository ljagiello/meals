"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Slot } from "@/domain/drafts";
import { type InStock, type MealUse, needsByMeal } from "@/domain/needs";
import { createClient } from "@/lib/supabase/client";

/** Which planned meal takes which food, from today on. */
export const plannedUsesQuery = queryOptions({
  queryKey: ["meals", "uses"],
  queryFn: async (): Promise<MealUse[]> => {
    const { data, error } = await createClient().from("planned_uses").select();
    if (error) throw error;
    // The types of a view allow null everywhere; these columns never are.
    return data.flatMap((row) =>
      row.planned_meal_id && row.product_id && row.date && row.slot
        ? [
            {
              mealId: row.planned_meal_id,
              date: row.date,
              slot: Slot.parse(row.slot),
              dish: row.dish ?? "",
              recipeId: row.recipe_id,
              productId: row.product_id,
              name: row.name ?? "",
              aisle: row.aisle ?? "other",
              kcal: row.kcal,
              grams: row.grams,
              isOpen: row.is_open ?? false,
              isStaple: row.is_staple ?? false,
              isOptional: row.is_optional ?? false,
              isSide: row.is_side ?? false,
            },
          ]
        : [],
    );
  },
});

export const inStockQuery = queryOptions({
  queryKey: ["kitchen", "in stock"],
  queryFn: async (): Promise<InStock[]> => {
    const { data, error } = await createClient()
      .from("stock_amounts")
      .select("product_id, est_g, low_g, high_g, is_low, is_stale");
    if (error) throw error;
    return data.flatMap((row) =>
      row.product_id
        ? [
            {
              productId: row.product_id,
              estG: row.est_g,
              lowG: row.low_g ?? 0,
              highG: row.high_g,
              isLow: row.is_low ?? false,
              isStale: row.is_stale ?? false,
            },
          ]
        : [],
    );
  },
});

/** What the planned meals need and what is there. undefined = still loading. */
export function useNeeds() {
  const uses = useQuery(plannedUsesQuery);
  const stock = useQuery(inStockQuery);
  return useMemo(
    () =>
      uses.data && stock.data
        ? {
            uses: uses.data,
            stock: stock.data,
            ...needsByMeal(uses.data, stock.data),
          }
        : undefined,
    [uses.data, stock.data],
  );
}
