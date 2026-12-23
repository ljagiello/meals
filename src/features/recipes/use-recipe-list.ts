"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { Slot } from "@/domain/drafts";
import { useHousehold } from "@/lib/household";
import { createClient } from "@/lib/supabase/client";
import {
  type ListedRecipe,
  matching,
  recipeRows,
  type SoonMeal,
} from "./recipe-list";

const listQuery = queryOptions({
  queryKey: ["recipes", "list"],
  queryFn: async (): Promise<ListedRecipe[]> => {
    const supabase = createClient();
    const [recipes, cooked] = await Promise.all([
      supabase
        .from("recipes")
        .select(
          `id, title, short_title, total_minutes, servings, recipe_ratings (rating),
           recipe_components (id, recipe_ingredients (grams, amount_open, optional, products (id, usable_fraction, never_buy)))`,
        )
        .is("archived_at", null),
      supabase.from("recipe_nutrition").select("recipe_id, last_cooked_on"),
    ]);
    if (recipes.error) throw recipes.error;
    if (cooked.error) throw cooked.error;
    const last = new Map(
      cooked.data.map((row) => [row.recipe_id, row.last_cooked_on]),
    );
    return recipes.data.map((row) => ({
      id: row.id,
      title: row.title,
      shortTitle: row.short_title,
      minutes: row.total_minutes,
      servings: row.servings,
      ratings: row.recipe_ratings.map(({ rating }) => rating),
      lastCookedOn: last.get(row.id) ?? null,
      parts: row.recipe_components.map((part) => ({
        id: part.id,
        takes: part.recipe_ingredients.map((line) => ({
          productId: line.products.id,
          grams: line.grams,
          isOpen: line.amount_open,
          optional: line.optional,
          usableFraction: line.products.usable_fraction,
          neverBuy: line.products.never_buy,
        })),
      })),
    }));
  },
});

const soonQuery = (today: string) =>
  queryOptions({
    queryKey: ["meals", "to cook", today],
    queryFn: async (): Promise<SoonMeal[]> => {
      const { data, error } = await createClient()
        .from("planned_meals")
        .select(
          "date, slot, recipe_id, planned_components (recipe_component_id, batch_factor)",
        )
        .gte("date", today)
        .eq("status", "planned")
        .is("leftover_of", null); // leftovers are cooked with the meal before
      if (error) throw error;
      return data.flatMap(({ date, slot, recipe_id, planned_components }) =>
        recipe_id
          ? [
              {
                date,
                slot: Slot.parse(slot),
                recipeId: recipe_id,
                factors: new Map(
                  planned_components.flatMap((part) =>
                    part.recipe_component_id
                      ? [[part.recipe_component_id, part.batch_factor] as const]
                      : [],
                  ),
                ),
              },
            ]
          : [],
      );
    },
  });

const stockQuery = queryOptions({
  queryKey: ["kitchen", "surely there"],
  queryFn: async () => {
    const { data, error } = await createClient()
      .from("stock_amounts")
      .select("product_id, low_g, is_stale");
    if (error) throw error;
    return data.flatMap(({ product_id, low_g, is_stale }) =>
      product_id
        ? [{ productId: product_id, lowG: low_g ?? 0, isStale: !!is_stale }]
        : [],
    );
  },
});

/** The saved recipes as the list shows them. `data` is undefined until everything that decides the order is there. */
export function useRecipeList(text = "") {
  const { today, eaters } = useHousehold();
  const recipes = useQuery(listQuery);
  const soon = useQuery(soonQuery(today));
  const stock = useQuery(stockQuery);
  const parts = [recipes, soon, stock];
  const isFailed = parts.some(
    ({ isError, data }) => isError && data === undefined,
  );
  const retry = () => {
    for (const part of parts) if (part.isError) void part.refetch();
  };
  if (!recipes.data || !soon.data || !stock.data)
    return { rows: undefined, isFailed, retry };
  const found = new Set(matching(recipes.data, text).map(({ id }) => id));
  const rows = recipeRows({
    recipes: recipes.data,
    soon: soon.data,
    stock: stock.data,
    today,
    people: eaters.length,
  }).filter(({ id }) => found.has(id));
  return { rows, isFailed, retry };
}

/** The ids of all recipes that can be cooked without shopping. */
export function useAtHome(): Set<string> {
  const { rows = [] } = useRecipeList();
  return new Set(rows.filter((row) => row.allAtHome).map(({ id }) => id));
}
