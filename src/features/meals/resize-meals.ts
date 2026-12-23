import { mealJson } from "@/domain/rpc";
import { addDays, hourIn, type IsoDate } from "@/lib/dates";
import type { Household } from "@/lib/household";
import { checkOutcome, NotWritten } from "@/lib/outcome";
import type { createClient } from "@/lib/supabase/client";
import { loadComing } from "./load-meals";
import { loadDaySlots, loadKnowledge } from "./load-planning";
import { resized } from "./resize";

/** Nobody plans further ahead than this. */
const AHEAD = 60;
/** The other phone can be faster. Then the meals are read again. */
const TRIES = 3;

/**
 * New portions for everything that is planned and not eaten, weighed or set by hand: call it after new targets were saved, or with a
 * recipe after that one was changed. Resolves when all meals are right, also if there was nothing to do; throws if one could not be
 * saved. All or nothing, and calling it again is harmless. Screens fetch again through the caller's useSettle() and Realtime.
 */
export async function resizePlannedMeals(
  supabase: ReturnType<typeof createClient>,
  { eaters, timezone }: Pick<Household, "eaters" | "timezone">,
  today: IsoDate,
  { recipeId }: { recipeId?: string } = {},
): Promise<void> {
  for (let tries = 1; ; tries++) {
    const [{ meals }, knowledge, daySlots] = await Promise.all([
      loadComing(supabase, today),
      loadKnowledge(supabase, today),
      loadDaySlots(supabase, today, addDays(today, AHEAD)),
    ]);
    const plans = resized(
      { ...knowledge, daySlots },
      { eaters, meals },
      { today, hour: hourIn(timezone), recipeId },
    );
    if (plans.length === 0) return;
    const { data, error } = await supabase.rpc("resize_meals", {
      p_meals: plans.map(mealJson),
    });
    if (error) throw error;
    try {
      checkOutcome(data);
      return;
    } catch (refused) {
      if (!(refused instanceof NotWritten) || tries === TRIES) throw refused;
    }
  }
}
