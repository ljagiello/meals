"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/ui/toast";
import { type Change, carryOut, isStillThere } from "./changes";
import type { MealList } from "./load-meals";
import type { Planning } from "./planner";
import { LISTS } from "./use-meals";

const MEALS = ["meals"] as const;
/** The last tap on this phone. Only its message offers Undo: an older one would take back something else by now. */
let lastTap: string | null = null;

/** Carries out one change: shows it at once, writes it, offers Undo, and goes back to the truth if it was refused. */
export function useChange() {
  const client = useQueryClient();
  const settle = useSettle("meals");
  const toast = useToast();
  const { mutate } = useMutation({
    mutationKey: MEALS,
    scope: { id: "meals" },
    mutationFn: (change: Change) => carryOut(change, createClient()),
    onMutate: async (change) => {
      if (!change.isExtra) {
        lastTap = change.id;
        toast(null);
      }
      await client.cancelQueries({ queryKey: LISTS });
      const before = client.getQueriesData<MealList>({ queryKey: LISTS });
      client.setQueriesData<MealList>(
        { queryKey: LISTS },
        (list) => list && { ...list, meals: change.show(list.meals) },
      );
      return before;
    },
    onSuccess: (_, change) => {
      const { id, text, undo } = change;
      if (text && id === lastTap)
        toast({ text, undo: undo && (() => mutate(undo())) });
      void sendCloser(change);
    },
    onError: (error, { isExtra }, before) => {
      // With other taps still waiting, going back would drop them from the screen. The last one fetches the truth.
      if (client.isMutating({ mutationKey: MEALS }) === 1)
        for (const [key, list] of before ?? []) client.setQueryData(key, list);
      if (!isExtra) toast({ text: failureText(error) });
    },
    // Not waited for: the next tap is sent at once, not after everything has been read again.
    onSettled: () => void settle(),
  });
  /** Not waited for: other taps are sent meanwhile. */
  const sendCloser = async (change: Change) => {
    const next = await change.closer?.();
    const lists = client.getQueriesData<MealList>({ queryKey: LISTS });
    if (
      next &&
      lists.some(([, list]) => isStillThere(change, list?.meals ?? []))
    )
      mutate(next);
  };
  return (change: Change) => mutate(change);
}

/** The same for changes that need the planner: waits for what it knows, if that is not there yet. */
export function usePlannedChange(load: () => Promise<Planning>) {
  const change = useChange();
  const toast = useToast();
  return async (make: (planning: Planning) => Change | string) => {
    try {
      const made = make(await load());
      if (typeof made === "string") toast({ text: made });
      else change(made);
    } catch (error) {
      console.error(error);
      toast({ text: "Not saved. Try again." });
    }
  };
}
