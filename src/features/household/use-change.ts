"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { type Household, useHousehold } from "@/lib/household";
import { useSettle } from "@/lib/live-query";
import { failureText } from "@/lib/outcome";
import { useToast } from "@/ui/toast";

export type Settings = Pick<
  Household,
  "eaters" | "stores" | "timezone" | "recipeUnits"
>;
/** Shows `next` at once, writes it, then asks the server for the layout again. A failed write puts the old state back. */
export type Change = (
  next: Partial<Settings>,
  write: () => PromiseLike<unknown>,
) => void;

/** People, shops, units and time zone come with the signed-in layout, not from a query. */
export function useSettings(): Settings & { change: Change } {
  const { eaters, stores, timezone, recipeUnits } = useHousehold();
  const router = useRouter();
  const toast = useToast();
  const [shown, show] = useOptimistic(
    { eaters, stores, timezone, recipeUnits },
    (now: Settings, next: Partial<Settings>) => ({ ...now, ...next }),
  );
  // One after another, so that the last tap also arrives last.
  const { mutateAsync } = useMutation({
    mutationKey: ["meals"],
    scope: { id: "meals" },
    mutationFn: async (write: () => PromiseLike<unknown>) => {
      await write();
    },
    onSettled: useSettle("meals"),
  });
  const change: Change = (next, write) =>
    startTransition(async () => {
      show(next);
      try {
        await mutateAsync(write);
        startTransition(() => router.refresh());
      } catch (error) {
        // No refresh here: without a signal it would end in the browser's own error page. What the other phone changed comes with the next return to the app.
        toast({
          text:
            error instanceof Error
              ? failureText(error)
              : "Not saved. Try again.",
        });
      }
    });
  return { ...shown, change };
}
