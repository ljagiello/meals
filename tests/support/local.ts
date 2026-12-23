import { existsSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import {
  createClient,
  isAuthError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types.ts";

export type Client = SupabaseClient<Database>;

// Written by scripts/local-env.sh.
if (existsSync("e2e/.env")) process.loadEnvFile("e2e/.env");

/** The local stack, or an error. Every helper that needs the secret key gets it here. */
export function localStack() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.LOCAL_SUPABASE_SECRET_KEY; // printed by `supabase status`; local stack only
  if (url !== "http://127.0.0.1:54321" || !publishable || !secret)
    throw new Error("This runs only against the local Supabase");
  const admin = createClient<Database>(url, secret, {
    auth: { persistSession: false },
  });
  return { url, publishable, admin };
}

/**
 * Signs in a sample adult from supabase/seed.sql. Returns a client that acts as that adult, and the session cookies.
 * Tests run at the same time, and a second sign-in link for one account cancels the first, so a canceled one is tried again.
 */
export async function signIn(household = "sample", adult: 1 | 2 = 1) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await signInOnce(household, adult);
    } catch (error) {
      if (attempt === 8 || !isAuthError(error) || error.code !== "otp_expired")
        throw error;
      await new Promise((done) =>
        setTimeout(done, attempt * 50 * (1 + Math.random())),
      );
    }
  }
}

async function signInOnce(household: string, adult: 1 | 2) {
  const { url, publishable, admin } = localStack();
  const email = `${household}.${adult}@jagiello.org`;
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (link.error) throw link.error;
  const jar = new Map<string, string>();
  const client = createServerClient<Database>(url, publishable, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) jar.set(name, value);
      },
    },
  });
  const { data, error } = await client.auth.verifyOtp({
    type: "magiclink",
    token_hash: link.data.properties.hashed_token,
  });
  if (error) throw error;
  if (!data.user) throw new Error(`No session for ${email}`);
  const cookies = [...jar]
    .filter(([, value]) => value)
    .map(([name, value]) => ({ name, value }));
  return { client: client as Client, userId: data.user.id, email, cookies };
}
