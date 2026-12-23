"use client";

import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { addDays, type IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { createClient } from "@/lib/supabase/client";
import { type Coming, loadComing, loadEarlier, loadOne } from "./load-meals";
import { loadDaySlots, loadKnowledge } from "./load-planning";
import type { Meal } from "./meal";
import type { Planning } from "./planner";

/** Every list of planned meals on this phone. A change shows in all of them at once. */
export const LISTS = ["meals", "list"] as const;
/** What a meal, its people and its records are made of. Only pages listen, never sheets: one channel per screen. */
export const MEAL_TABLES = [
  "planned_meals",
  "planned_meal_eaters",
  "intake_meals",
] as const;

export const comingQuery = (today: IsoDate) =>
  queryOptions({
    queryKey: [...LISTS, "coming", today],
    queryFn: () => loadComing(createClient(), today),
  });
export const earlierQuery = (today: IsoDate, days: number) =>
  queryOptions({
    queryKey: [...LISTS, "earlier", today, days],
    queryFn: () => loadEarlier(createClient(), addDays(today, -days), today),
  });

/** One meal and the meals tied to it as leftovers. */
export function useMeal(id: string | null): Meal | null | undefined {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: [...LISTS, "one", id],
    queryFn: () => (id ? loadOne(createClient(), id) : { meals: [] }),
    enabled: id !== null,
    // The page that opened the sheet has it already.
    placeholderData: () => ({
      meals: client
        .getQueriesData<{ meals: Meal[] }>({ queryKey: LISTS })
        .flatMap(([, list]) => list?.meals ?? [])
        .filter((meal) => meal.plan.id === id)
        .slice(0, 1),
    }),
  });
  if (id === null) return null;
  return data && (data.meals.find((meal) => meal.plan.id === id) ?? null);
}

const knowledgeQuery = (today: IsoDate) =>
  queryOptions({
    queryKey: ["meals", "planning", today],
    queryFn: () => loadKnowledge(createClient(), today),
  });
const daySlotsQuery = (from: IsoDate, to: IsoDate) =>
  queryOptions({
    queryKey: ["meals", "day slots", from, to],
    queryFn: () => loadDaySlots(createClient(), from, to),
  });

/** What the planner knows about these days; undefined while loading. Every sheet that plans uses this one. */
export function usePlanning(days: { from: IsoDate; to: IsoDate } | null) {
  const { today } = useHousehold();
  const enabled = days !== null;
  const { from, to } = days ?? { from: today, to: today };
  const knowledge = useQuery({ ...knowledgeQuery(today), enabled });
  const slots = useQuery({ ...daySlotsQuery(from, to), enabled });
  const planning = useMemo(
    (): Planning | undefined =>
      knowledge.data && slots.data
        ? { ...knowledge.data, daySlots: slots.data }
        : undefined,
    [knowledge.data, slots.data],
  );
  return {
    planning: enabled ? planning : undefined,
    isFailed: !planning && (knowledge.isError || slots.isError),
  };
}

/** The coming meals and who plans them. */
export function useSituation(initial?: Coming) {
  const { today, eaters, cooldownDays } = useHousehold();
  const { data, isError } = useQuery({
    ...comingQuery(today),
    // From the server, for the first look. After midnight, or on the way back to this page, it is old.
    initialData: initial?.today === today ? initial : undefined,
    initialDataUpdatedAt: initial?.loadedAt,
  });
  const situation = useMemo(
    () => ({ eaters, cooldownDays, meals: data?.meals ?? [] }),
    [eaters, cooldownDays, data],
  );
  return { situation, coming: data, isFailed: isError && !data };
}
