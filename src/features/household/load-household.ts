import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { requireMember } from "@/lib/auth";
import { todayIn } from "@/lib/dates";
import type { Household } from "@/lib/household";

/** What the signed-in layout and server-rendered pages need, read once per request. The setup comes first: names, then which of them this account is. */
export const loadHousehold = cache(async () => {
  await connection();
  const { supabase, userId } = await requireMember();
  const [household, eaters, stores] = await Promise.all([
    supabase.from("households").select("id, timezone, cooldown_days").single(),
    supabase
      .from("eaters")
      .select("id, name, target_mode, user_id")
      .order("position"),
    supabase.from("stores").select("id, name, position").order("position"),
  ]);
  for (const { error } of [household, eaters, stores]) if (error) throw error;
  if (!household.data || !eaters.data || !stores.data)
    throw new Error("The household could not be loaded");
  if (!eaters.data.some((eater) => eater.user_id === userId))
    redirect("/setup");
  const value: Household = {
    id: household.data.id,
    timezone: household.data.timezone,
    cooldownDays: household.data.cooldown_days,
    eaters: eaters.data.map((eater) => ({
      id: eater.id,
      name: eater.name,
      targetMode: eater.target_mode === "floor" ? "floor" : "range",
      userId: eater.user_id,
    })),
    stores: stores.data,
    userId,
  };
  return { household: value, serverToday: todayIn(value.timezone) };
});
