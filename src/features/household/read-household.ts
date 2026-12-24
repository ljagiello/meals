import type { SupabaseClient } from "@supabase/supabase-js";
import type { Household } from "@/lib/household";
import type { Database } from "@/lib/supabase/database.types";

/** Everything about the household except who is signed in. The access rules leave only the caller's own. */
export async function readHousehold(
  supabase: SupabaseClient<Database>,
): Promise<Omit<Household, "userId">> {
  const [household, eaters, stores] = await Promise.all([
    supabase
      .from("households")
      .select("id, timezone, cooldown_days, recipe_units")
      .single()
      .throwOnError(),
    supabase
      .from("eaters")
      .select("id, name, target_mode, user_id")
      .order("position")
      .order("id")
      .throwOnError(),
    supabase
      .from("stores")
      .select("id, name, position")
      .order("position")
      .order("name")
      .throwOnError(),
  ]);
  return {
    id: household.data.id,
    timezone: household.data.timezone,
    cooldownDays: household.data.cooldown_days,
    recipeUnits: household.data.recipe_units === "us" ? "us" : "metric",
    eaters: eaters.data.map((eater) => ({
      id: eater.id,
      name: eater.name,
      targetMode: eater.target_mode === "floor" ? "floor" : "range",
      userId: eater.user_id,
    })),
    stores: stores.data,
  };
}
