import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

const getAccess = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data) return null;
  const userId = data.claims.sub;
  // The policy shows members the whole household, so ask for the caller's own row.
  const { data: member, error } = await supabase
    .from("household_members")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error; // a database problem is not the same as "not a member"
  const email = data.claims.email ?? "";
  return { supabase, userId, email, isMember: member !== null };
});

/** First line of every Server Action and Route Handler. Returns null when not allowed. */
export async function getMember() {
  const access = await getAccess();
  return access?.isMember ? access : null;
}

/** First line of every page. A signed-in outsider sees "This account isn't set up yet", never an empty app. */
export async function requireMember() {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (!access.isMember) redirect("/not-set-up");
  return access;
}

/** For the one page that a signed-in outsider may see. Null when signed out. */
export const getAccount = async () => {
  const access = await getAccess();
  return access && { email: access.email, isMember: access.isMember };
};

/** Access token that outlives a background job. Call in the Route Handler, before responding. */
export async function tokenForJob(minSeconds = 600): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession(); // read only after getMember() has verified the user
  const session = data.session;
  if (!session) return null;
  const left = (session.expires_at ?? 0) - Date.now() / 1000;
  if (left > minSeconds) return session.access_token;
  const { data: fresh } = await supabase.auth.refreshSession(); // cookies are still writable here
  return fresh.session?.access_token ?? null;
}
