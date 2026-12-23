"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { useHousehold } from "@/lib/household";
import { useLiveUpdates } from "@/lib/live-query";
import { dailyPhotoCleanup } from "@/lib/photo-cleanup";
import { createClient } from "@/lib/supabase/client";
import { readHousehold } from "./read-household";

/**
 * Quiet jobs when the app opens, when a phone comes back to it, and when the date changes on an open page: past meals take
 * their ingredients out of the kitchen, and import photos that are due get deleted. A phone that comes back also gets the
 * names, shops and time zone that the other phone changed meanwhile.
 */
export function OnOpen() {
  const { today, userId: _, ...shown } = useHousehold();
  useLiveUpdates(shown.id);
  const client = useQueryClient();
  const router = useRouter();

  const follow = useEffectEvent(async () => {
    const now = await readHousehold(createClient());
    // Compared first: a page refresh without a signal would end in the browser's own error page.
    if (JSON.stringify(now) !== JSON.stringify(shown)) router.refresh();
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `today` means there is a new past day
  useEffect(() => {
    const run = async () => {
      const supabase = createClient();
      const { data: settled, error } = await supabase.rpc("settle_past_meals");
      if (error)
        console.warn("Past meals were not settled; it runs again later");
      if (settled) await client.invalidateQueries();
      await dailyPhotoCleanup(supabase).catch(() =>
        console.warn("Photo clean-up failed; it runs again later"),
      );
    };
    const comeBack = () => {
      if (document.visibilityState !== "visible") return;
      void run();
      void follow().catch(() => {}); // no signal: the next return tries again
    };
    if (document.visibilityState === "visible") void run();
    document.addEventListener("visibilitychange", comeBack);
    return () => document.removeEventListener("visibilitychange", comeBack);
  }, [client, today]);
  return null;
}
