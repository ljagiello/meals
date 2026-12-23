"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRefetchOnChange } from "@/lib/live-query";

const TABLES = [
  "planned_meals",
  "planned_meal_eaters",
  "intake_meals",
] as const;

/**
 * The Nutrition pages are drawn on the server. This query stands for them: whatever marks "nutrition" as old, such as a corrected meal
 * on this or the other phone, or coming back to the app, draws them again.
 */
export function KeepFresh() {
  const router = useRouter();
  useQuery({
    queryKey: ["nutrition", "page"],
    queryFn: () => {
      router.refresh();
      return true;
    },
    initialData: true,
  });
  useRefetchOnChange("nutrition", TABLES);
  return null;
}
