"use server";
import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signInWithGoogle() {
  const origin = (await headers()).get("origin"); // must be on Supabase's redirect allowlist
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      queryParams: { hd: "jagiello.org", prompt: "select_account" }, // hint only, not security
    },
  });
  if (error || !data.url) redirect("/login?error=failed");
  redirect(data.url as Route); // Google's address, not one of our typed routes
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }); // this phone only
  redirect("/login");
}
