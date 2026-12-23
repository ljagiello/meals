"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useHousehold } from "@/lib/household";
import { dailyPhotoCleanup } from "@/lib/photo-cleanup";
import { createClient } from "@/lib/supabase/client";

/**
 * Two quiet jobs when the app opens, when a phone comes back to it, and when the date changes on an open page:
 * past meals take their ingredients out of the kitchen, and import photos that are due get deleted.
 */
export function OnOpen() {
  const { today } = useHousehold();
  const client = useQueryClient();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `today` means there is a new past day
  useEffect(() => {
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      const supabase = createClient();
      const { data: settled, error } = await supabase.rpc("settle_past_meals");
      if (error)
        console.warn("Past meals were not settled; it runs again later");
      if (settled) await client.invalidateQueries();
      await dailyPhotoCleanup(supabase).catch(() =>
        console.warn("Photo clean-up failed; it runs again later"),
      );
    };
    void run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [client, today]);
  return null;
}
