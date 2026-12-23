import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { requireMember } from "@/lib/auth";
import { todayIn } from "@/lib/dates";
import { readHousehold } from "./read-household";

/** What the signed-in layout and server-rendered pages need, read once per request. The setup comes first: names, then which of them this account is. */
export const loadHousehold = cache(async () => {
  await connection();
  const { supabase, userId } = await requireMember();
  const household = await readHousehold(supabase);
  if (!household.eaters.some((eater) => eater.userId === userId))
    redirect("/setup");
  return {
    household: { ...household, userId },
    serverToday: todayIn(household.timezone),
  };
});
