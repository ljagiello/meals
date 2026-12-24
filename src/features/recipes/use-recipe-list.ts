"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { isAllAtHome } from "@/domain/needs";
import { useHousehold } from "@/lib/household";
import { createClient } from "@/lib/supabase/client";
import { type ListedRecipe, matching, recipeRows } from "./recipe-list";
import { inStockQuery, plannedUsesQuery } from "./use-needs";

const listQuery = queryOptions({
  queryKey: ["recipes", "list"],
  queryFn: async (): Promise<ListedRecipe[]> => {
    const supabase = createClient();
    const [recipes, cooked] = await Promise.all([
      supabase
        .from("recipes")
        .select(
          `id, title, short_title, total_minutes, servings, recipe_ratings (rating),
           recipe_components (recipe_ingredients (grams, amount_open, optional, products (id, name, aisle, kcal, is_staple, usable_fraction, never_buy)))`,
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
      lines: row.recipe_components.flatMap((part) =>
        part.recipe_ingredients.map(({ products: food, ...line }) => ({
          productId: food.id,
          name: food.name,
          aisle: food.aisle,
          kcal: food.kcal,
          grams: line.grams,
          isOpen: line.amount_open,
          isStaple: food.is_staple,
          isOptional: line.optional,
          usableFraction: food.usable_fraction,
          neverBuy: food.never_buy,
        })),
      ),
    }));
  },
});

/** The saved recipes as the list shows them. `rows` is undefined until everything that decides the order is there. */
export function useRecipeList(text = "", insteadOf: string | null = null) {
  const { today, eaters } = useHousehold();
  const recipes = useQuery(listQuery);
  const planned = useQuery(plannedUsesQuery);
  const stock = useQuery(inStockQuery);
  const parts = [recipes, planned, stock];
  const isFailed = parts.some(
    ({ isError, data }) => isError && data === undefined,
  );
  const retry = () => {
    for (const part of parts) if (part.isError) void part.refetch();
  };
  if (!recipes.data || !planned.data || !stock.data)
    return { rows: undefined, isFailed, retry };
  const found = new Set(matching(recipes.data, text).map(({ id }) => id));
  const rows = recipeRows({
    recipes: recipes.data,
    planned: planned.data,
    stock: stock.data,
    today,
    people: eaters.length,
    insteadOf,
  }).filter(({ id }) => found.has(id));
  return { rows, isFailed, retry };
}

/** The ids of all recipes that can be cooked without shopping. */
export function useAtHome(): Set<string> {
  const { rows = [] } = useRecipeList();
  return new Set(
    rows.filter(({ needs }) => isAllAtHome(needs)).map(({ id }) => id),
  );
}
