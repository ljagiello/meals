"use client";

import {
  queryOptions,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { addDays, type IsoDate } from "@/lib/dates";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange } from "@/lib/live-query";
import { createClient } from "@/lib/supabase/client";
import { loadComing, loadEarlier, loadOne, type MealList } from "./load-meals";
import { loadDaySlots, loadKnowledge } from "./load-planning";
import type { Meal } from "./meal";
import type { Planning } from "./planner";

/** What a meal, its people and its records are made of. */
const TABLES = [
  "planned_meals",
  "planned_meal_eaters",
  "intake_meals",
] as const;
/** Fetch the meals again when the other phone changes one. Every page and every sheet that shows meals calls it. */
export const useLiveMeals = () => useRefetchOnChange("meals", TABLES);

/** Every list of planned meals on this phone. A change shows in all of them at once. */
export const LISTS = ["meals", "list"] as const;
/**
 * The key of weighing the pots of one meal. It writes the meal without change_meal(), so a tap on the meal from before it would be
 * refused. The mutation returns when it was saved.
 */
export const weighing = (mealId: string | null) =>
  ["meals", "weighing", mealId] as const;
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

/** One meal and the meals tied to it as leftovers. undefined = still loading, null = there is no such meal. */
export function useMeal(id: string | null): {
  meal: Meal | null | undefined;
  linked: Meal[];
  /**
   * A new weight from this phone is on its way, or the meal is being read again after it: a sheet waits that long. Without a signal, or
   * if the reading fails, it shows the meal as it is known, never nothing.
   */
  isOutdated: boolean;
} {
  const client = useQueryClient();
  const { data, dataUpdatedAt, isFetching } = useQuery({
    queryKey: [...LISTS, "one", id],
    queryFn: () => (id ? loadOne(createClient(), id) : { meals: [] }),
    enabled: id !== null,
    // The page that opened the sheet has it already.
    placeholderData: () => {
      const meal = client
        .getQueriesData<MealList>({ queryKey: LISTS })
        .flatMap(([, list]) => list?.meals ?? [])
        .find((one) => one.plan.id === id);
      return meal && { meals: [meal] };
    },
  });
  const weighed = useMutationState({
    filters: { mutationKey: weighing(id) },
    select: ({ state: { status, isPaused, data } }) => ({
      isOnItsWay: status === "pending" && !isPaused,
      savedAt: typeof data === "number" ? data : 0,
    }),
  });
  if (id === null) return { meal: null, linked: [], isOutdated: false };
  return {
    meal: data && (data.meals.find((meal) => meal.plan.id === id) ?? null),
    linked: data?.meals ?? [],
    isOutdated: weighed.some(
      ({ isOnItsWay, savedAt }) =>
        isOnItsWay || (isFetching && dataUpdatedAt < savedAt),
    ),
  };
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

/** Further ahead nobody has recorded anything. */
const AHEAD = 21;
/** What the planner knows, for a coming date or for one past day. `planning` is undefined while loading; `load` waits for it. */
export function usePlanning(date: IsoDate) {
  const { today } = useHousehold();
  const client = useQueryClient();
  const isPast = date < today;
  const knows = knowledgeQuery(today);
  const ate = isPast
    ? daySlotsQuery(date, date)
    : daySlotsQuery(today, addDays(today, AHEAD));
  const knowledge = useQuery(knows);
  const daySlots = useQuery(ate);
  const planning = useMemo(
    (): Planning | undefined =>
      knowledge.data && daySlots.data
        ? { ...knowledge.data, daySlots: daySlots.data }
        : undefined,
    [knowledge.data, daySlots.data],
  );
  const load = async (): Promise<Planning> => {
    if (planning) return planning;
    const [known, slots] = await Promise.all([
      client.ensureQueryData(knows),
      client.ensureQueryData(ate),
    ]);
    return { ...known, daySlots: slots };
  };
  return { planning, load };
}

/** The coming meals and who plans them. */
export function useSituation() {
  const { today, eaters, cooldownDays } = useHousehold();
  const { data, isError, isFetching, refetch } = useQuery({
    ...comingQuery(today),
    placeholderData: (old) => old, // after midnight the meals stay on the screen while they are fetched again
  });
  const situation = useMemo(
    () => ({ eaters, cooldownDays, meals: data?.meals ?? [] }),
    [eaters, cooldownDays, data],
  );
  return {
    situation,
    coming: data,
    isFetching,
    isFailed: isError && !data,
    retry: () => void refetch(),
  };
}
