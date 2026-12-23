import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { RECIPE_KEYS } from "@/content/starter";
import { FirstRun } from "@/features/household/first-run";
import { WhichOne } from "@/features/household/which-one";
import { requireMember } from "@/lib/auth";

export const metadata: Metadata = { title: "Setup" };

/** Nobody named yet: the whole setup. Named by the other adult: only "Which one are you?". Else there is nothing to do here. */
async function Setup() {
  await connection();
  const { supabase, userId } = await requireMember();
  const { data: eaters } = await supabase
    .from("eaters")
    .select("id, name, user_id")
    .order("position")
    .throwOnError();
  if (eaters.length === 0)
    return <FirstRun userId={userId} dishCount={RECIPE_KEYS.length} />;
  if (eaters.some((eater) => eater.user_id === userId)) redirect("/");
  return (
    <WhichOne
      free={eaters.filter((eater) => !eater.user_id)}
      count={eaters.length}
      userId={userId}
    />
  );
}

export default function SetupPage() {
  return (
    <Suspense>
      <Setup />
    </Suspense>
  );
}
