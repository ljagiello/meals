// Waiting for src/content.
import type { createClient } from "@/lib/supabase/client";

export const STARTER_DISHES = 25;
export async function addStarterContent(
  _supabase: ReturnType<typeof createClient>,
): Promise<void> {}
