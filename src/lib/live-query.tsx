"use client";

import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { NotWritten } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

/** The tables that the migrations publish to Realtime. Change both together. */
type LiveTable = Extract<
  keyof Database["public"]["Tables"],
  | "shopping_items"
  | "shopping_lists"
  | "planned_meals"
  | "planned_meal_eaters"
  | "intake_meals"
  | "stock_items"
  | "shopping_visits"
>;

/**
 * Postgres refused the write itself, so repeating it cannot help: raised by our
 * functions (P0), bad data (22, 23) or not allowed (42). All five characters count: a request that
 * timed out has the code 23, and that one must be sent again.
 */
export const isFinal = (error: Error) =>
  error instanceof NotWritten ||
  ("code" in error && /^(P0|22|23|42)\w{3}$/.test(String(error.code)));

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: "always",
        // The Supabase client repeats a failed read itself, for about 7 seconds. Both together left a page blank for 35.
        retry: false,
      },
      mutations: {
        retry: (failures, error) => failures < 3 && !isFinal(error),
      },
    },
  });
}

/** One client for all live screens, so a pending tap survives navigation. */
export function LiveQueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/**
 * First element of every query key and mutation key. A write in one place can change what another shows
 * (a ticked item is at home, a new dish needs other food), so useSettle() marks all of them as old.
 */
export type LiveKey =
  "meals" | "recipes" | "shopping" | "kitchen" | "nutrition";

/** Fetch again once the last pending write of a screen settles. Screens with writes still waiting keep what they show. */
export function useSettle(key: LiveKey) {
  const client = useQueryClient();
  return () => {
    if (client.isMutating({ mutationKey: [key] }) !== 1) return;
    return client.invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey[0] === key ||
        client.isMutating({ mutationKey: [queryKey[0]] }) === 0,
    });
  };
}

/**
 * Treats every Realtime event as "refetch", so events carry only the row id and
 * never food data. Also refetches on each (re)connect, because events sent while
 * the phone was asleep are lost.
 */
export function useRefetchOnChange(
  name: LiveKey,
  tables: readonly LiveTable[],
) {
  const client = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refetch = () => {
      timer = undefined;
      if (client.isMutating({ mutationKey: [name] }) === 0) {
        void client.invalidateQueries({ queryKey: [name] });
      }
    };
    // One save sends several events. Collect them, then refetch once.
    const refetchSoon = () => {
      timer ??= setTimeout(refetch, 250);
    };
    const supabase = createClient();
    // A name of its own: two mounted components may listen for the same key, and a shared channel takes no new listeners.
    const channel = supabase.channel(`${name}:${crypto.randomUUID()}`);
    for (const table of tables) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, select: ["id"] },
        refetchSoon,
      );
    }
    // "SUBSCRIBED" comes a moment before the server listens to the database. Its own message closes that gap.
    channel.on("system", {}, refetchSoon);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") refetchSoon();
    });
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [client, name, tables]);
}
