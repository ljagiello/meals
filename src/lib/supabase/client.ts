import { createBrowserClient } from "@supabase/ssr";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import type { Database } from "./database.types";

export const createClient = () =>
  createBrowserClient<Database>(supabaseUrl, supabaseKey);
