"use client";

import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useNeeds } from "@/features/recipes/use-needs";
import { useRecipeList } from "@/features/recipes/use-recipe-list";
import { type Foods, foodsOf } from "./foods";
import type { Meal } from "./meal";

const NOTHING_KNOWN: Map<string, Foods> = new Map();

/**
 * What the dishes are made of and what has to be bought if this meal gets one of them. undefined = on its way. If it cannot come, without a
 * signal for example, it is empty: the dishes can be chosen all the same.
 */
export function useFoods(meal: Meal | null): Map<string, Foods> | undefined {
  const { rows, isFailed } = useRecipeList("", meal?.plan.id ?? null);
  const needs = useNeeds();
  const isOnline = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  if (rows) return foodsOf(rows, needs, meal);
  return isFailed || !isOnline ? NOTHING_KNOWN : undefined;
}
