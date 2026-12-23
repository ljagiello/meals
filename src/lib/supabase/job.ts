import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import type { Database } from "./database.types";

/**
 * Client for work that continues in after(). It uses one fixed access token, so it can never
 * rotate the browser's refresh token at a moment when cookies can no longer be written.
 */
export const createJobClient = (accessToken: string) =>
  createClient<Database>(supabaseUrl, supabaseKey, {
    accessToken: async () => accessToken,
  });
