"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { NotWritten } from "@/lib/outcome";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

/** The tables that announce their changes (20261222001800_realtime.sql). Change both together. */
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

/** Which tables change what a screen shows. Kept after a screen is left: what it showed is old too, and is fetched when it opens again. */
const interests = new Map<LiveKey, Set<string>>();

/** When a message about a table last came in. */
const lastChange = new Map<string, number>();

/** A screen with writes still waiting keeps what it shows, and fetches after the last one. */
function fetchAgain(client: QueryClient, name: LiveKey) {
  if (client.isMutating({ mutationKey: [name] }) === 0)
    void client.invalidateQueries({ queryKey: [name] });
}

/** Shows what the other phone changes in these tables. The messages come through useLiveUpdates(). */
export function useRefetchOnChange(
  name: LiveKey,
  tables: readonly LiveTable[],
) {
  const client = useQueryClient();
  useEffect(() => {
    const known = interests.get(name) ?? new Set();
    for (const table of tables) known.add(table);
    interests.set(name, known);
    // The message may have come while the server was still drawing this page.
    const since = Date.now() - 10_000;
    if (tables.some((table) => (lastChange.get(table) ?? 0) > since))
      fetchAgain(client, name);
  }, [client, name, tables]);
}

/** Closing takes a moment, and a channel that is being closed cannot be opened again. */
let closed: Promise<unknown> = Promise.resolve();

/**
 * One private channel for the whole app, as long as it is open. The database says which table changed and nothing else; every message means
 * "fetch again". The same after each (re)connect, because messages sent while the phone was asleep are lost.
 */
export function useLiveUpdates(householdId: string) {
  const client = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = new Set<string>();
    let everything = false;
    const refetch = () => {
      timer = undefined;
      for (const [name, tables] of interests) {
        if (everything || [...tables].some((table) => changed.has(table)))
          fetchAgain(client, name);
      }
      changed.clear();
      everything = false;
    };
    // One tap can change several tables. Collect them, then refetch once.
    const refetchSoon = (table: unknown) => {
      if (typeof table === "string") {
        changed.add(table);
        lastChange.set(table, Date.now());
      } else everything = true;
      timer ??= setTimeout(refetch, 250);
    };

    const supabase = createClient();
    let channel: RealtimeChannel | undefined;
    let again: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const open = async () => {
      await closed;
      await supabase.realtime.setAuth(); // without it the first try would go out as a stranger
      if (stopped) return;
      channel = supabase
        .channel(`household:${householdId}`, { config: { private: true } })
        .on("broadcast", { event: "change" }, ({ payload }) =>
          refetchSoon(payload?.table),
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") refetchSoon(null);
          // After an error the channel tries again by itself, but not after the server closed it.
          if (status === "CLOSED" && !stopped) again = setTimeout(open, 5000);
        });
    };
    void open();
    const { data: login } = supabase.auth.onAuthStateChange((event) => {
      if (event === "TOKEN_REFRESHED") refetchSoon(null);
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(again);
      login.subscription.unsubscribe();
      if (channel) closed = supabase.removeChannel(channel);
    };
  }, [client, householdId]);
}
