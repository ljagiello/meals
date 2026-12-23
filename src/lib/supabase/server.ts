import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import type { Database } from "./database.types";

// One client per request. Never store it in module scope.
export async function createClient() {
  const store = await cookies();
  return createServerClient<Database>(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet)
            store.set(name, value, options);
        } catch {
          // Server Components cannot write cookies; proxy.ts already refreshed them.
        }
      },
    },
  });
}
