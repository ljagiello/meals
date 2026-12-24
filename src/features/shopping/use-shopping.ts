"use client";

import {
  type Mutation,
  type MutationOptions,
  onlineManager,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { applyChange, Change, type Shopping } from "@/domain/shopping";
import { plannedUsesQuery } from "@/features/recipes/use-needs";
import { useHousehold } from "@/lib/household";
import { useRefetchOnChange, useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { useToast } from "@/ui/toast";
import {
  forgetChange,
  keepChange,
  keepList,
  keptChanges,
  keptList,
} from "./kept";
import { fetchPlannedDays, fetchShopping, Refused, send } from "./send";

const SHOPPING = ["shopping"] as const;
const LIST = ["shopping", "list"] as const;
const TABLES = [
  "shopping_items",
  "shopping_lists",
  "shopping_visits",
  "planned_meals",
  // What an item is for: who still eats, and what is at home.
  "intake_meals",
  "stock_items",
] as const;

const refusal = (change: Change, error: Error): string => {
  const code = error instanceof Refused ? error.code : "";
  if (!("label" in change)) return failureText(error);
  if (code === "P0002") return `${change.label}: no longer on the list`;
  if (code === "P0001") return `${change.label}: already bought`;
  if (code === "P0010") return `${change.label}: changed since then`;
  return `${change.label}: not saved`;
};

/**
 * How every change of the list is sent: one after the other, in the order of the taps, and again and again until the
 * database has answered. A pending mutation is a waiting change; what it changes is laid over the list on the screen.
 */
function useChangeOptions(): MutationOptions<string | null, Error, Change> {
  const client = useQueryClient();
  const { userId } = useHousehold();
  const settle = useSettle("shopping");
  const toast = useToast();
  return {
    mutationKey: SHOPPING,
    scope: { id: "shopping" },
    mutationFn: send,
    retry: (_, error) => !(error instanceof Refused),
    retryDelay: (failures) => Math.min(1000 * 2 ** failures, 5000),
    onSuccess: async (standsAs, change) => {
      // Sent, so it no longer waits. It moves into the list itself, or the row would jump back until the next fetch.
      await client.cancelQueries({ queryKey: LIST });
      client.setQueryData<Shopping>(
        LIST,
        (old) => old && applyChange(old, change, userId),
      );
      if (change.kind === "add" && standsAs !== change.item)
        toast({ text: `${change.label}: already on the list` });
    },
    onError: (error, change) => toast({ text: refusal(change, error) }),
    // Not awaited: the next tick does not wait for the list to be fetched again.
    onSettled: () => void settle(),
  };
}

/** Keeps waiting changes through a reload and sends them from every page. Stands once in the signed-in layout. */
export function SendWaitingChanges() {
  const client = useQueryClient();
  const { userId } = useHousehold();
  const { mutate } = useMutation(useChangeOptions());
  useEffect(() => {
    const cache = client.getMutationCache();
    const changeOf = (mutation: Mutation<unknown, Error, unknown>) =>
      mutation.options.mutationKey?.[0] === SHOPPING[0]
        ? Change.safeParse(mutation.state.variables).data
        : undefined;
    const stop = cache.subscribe(({ mutation }) => {
      const change = mutation && changeOf(mutation);
      if (!change) return;
      if (mutation.state.status === "pending") keepChange(userId, change);
      else forgetChange(userId, change);
    });
    const known = new Set(cache.getAll().map((m) => changeOf(m)?.id));
    for (const change of keptChanges(userId))
      if (!known.has(change.id)) mutate(change);
    return stop;
  }, [client, mutate, userId]);
  return null;
}

/** The change without its id and time. */
type Wish = Change extends infer C
  ? C extends Change
    ? Omit<C, "id" | "at">
    : never
  : never;

export function useShopping() {
  const client = useQueryClient();
  const { userId } = useHousehold();
  const query = useQuery({
    queryKey: LIST,
    queryFn: () =>
      fetchShopping(client.fetchQuery({ ...plannedUsesQuery, staleTime: 0 })),
    gcTime: Number.POSITIVE_INFINITY, // still there after an hour on another page without signal
  });
  useRefetchOnChange("shopping", TABLES);

  const { data } = query;
  useEffect(() => {
    if (data) return void keepList(userId, data);
    const kept = keptList(userId);
    if (kept)
      client.setQueryData<Shopping>(LIST, (now) => now ?? kept.shopping, {
        updatedAt: kept.at,
      });
  }, [client, data, userId]);

  const { mutate } = useMutation(useChangeOptions());
  const waiting = useMutationState({
    filters: { mutationKey: SHOPPING, status: "pending" },
    select: ({ state }) => ({
      change: Change.safeParse(state.variables).data,
      failed: state.failureCount > 0,
    }),
  }).flatMap(({ change, failed }) => (change ? [{ change, failed }] : []));
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );

  return {
    /** The list with every waiting change on it. Undefined = not loaded yet. */
    shopping:
      data &&
      waiting.reduce((s, { change }) => applyChange(s, change, userId), data),
    /** Changes that cannot be sent now. Empty while there is signal: then a change takes a moment and is not worth a word. */
    unsent:
      !online || waiting.some(({ failed }) => failed)
        ? waiting.map(({ change }) => change)
        : [],
    /** Nothing to show, and nothing on its way. */
    isLost: !data && (query.isError || query.isPaused),
    retry: () => void query.refetch(),
    /** Shows at once, is sent when there is signal. Returns the id of the change. */
    change: (wish: Wish): string => {
      const id = crypto.randomUUID();
      mutate({ ...wish, id, at: new Date().toISOString() });
      return id;
    },
  };
}
export type ChangeList = ReturnType<typeof useShopping>["change"];

export function usePlannedDays() {
  const { today } = useHousehold();
  return useQuery({
    queryKey: ["shopping", "days", today],
    queryFn: () => fetchPlannedDays(today),
    gcTime: Number.POSITIVE_INFINITY,
  });
}
