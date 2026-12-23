// A meal eaten somewhere else, typed in: "two tacos and a small salad". For the screens of "meals". Neither function throws for a
// missing AI, an unknown food or no connection to it: then the person's normal meal counts.
import { z } from "zod";
import { cut } from "@/domain/clean-text";
import type { Slot } from "@/domain/drafts";
import { guessFromDescription, guessMeal, type MealGuess } from "@/domain/plan";
import { createClient } from "@/lib/supabase/client";
import { EatenOutDraft, estimateMeal } from "./ai/estimate-meal";
import { Dish, portionOf, splitMeal } from "./match-dish";

export type TypedFood = EatenOutDraft["items"][number] & {
  /** Not what was typed: a fixed sample from the local stack. */
  isSample?: true;
};

const Answer = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    foods: EatenOutDraft.shape.items,
    isSample: z.boolean().default(false),
  }),
  z.object({ ok: z.literal(false) }),
]);

/** Typed words -> foods with count and size. AI does it; without it, simple rules do. */
export async function readTypedMeal(text: string): Promise<TypedFood[]> {
  try {
    const response = await fetch("/api/meals/typed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: cut(text.trim(), 300) }),
      signal: AbortSignal.timeout(20_000),
    });
    const answer = Answer.safeParse(await response.json());
    if (answer.success && answer.data.ok && answer.data.foods.length > 0) {
      const { foods, isSample } = answer.data;
      return isSample
        ? foods.map((food) => ({ ...food, isSample: true }))
        : foods;
    }
  } catch {
    // No connection, too slow, or no answer in JSON.
  }
  return splitMeal(text);
}

/** Under this name the numbers stand on the Nutrition page. The one place where a sample could be taken for the real meal. */
export function guessName(text: string, foods: TypedFood[]): string {
  const typed = cut(text.trim(), 150);
  return typed !== "" && foods.some((food) => food.isSample)
    ? `${typed} (sample)`
    : typed;
}

/** The most a guess can hold (MealGuess). More than that is a typo, not a meal. */
const MOST = { kcal: 5000, proteinG: 400 };

/** Pure: foods, the table and the person's normal meal -> what counts. */
export function guessTyped(
  name: string,
  foods: TypedFood[],
  dishes: Dish[],
  normal: MealGuess | null,
): MealGuess | null {
  const estimate = estimateMeal({ items: foods }, (food) =>
    portionOf(dishes, food),
  );
  const { range } = estimate;
  const isTooMuch =
    range !== null &&
    (range.high.kcal > MOST.kcal || range.high.proteinG > MOST.proteinG);
  return guessFromDescription(
    isTooMuch ? { ...estimate, range: null } : estimate,
    name,
    normal,
  );
}

/** A range for a typed meal. null = nothing is known, neither the foods nor this person's normal meal. Throws only when the database does. */
export async function estimateTypedMeal({
  text,
  foods,
  eaterId,
  date,
  slot,
}: {
  text: string;
  foods: TypedFood[];
  eaterId: string;
  date: string;
  slot: Slot;
}): Promise<MealGuess | null> {
  const name = guessName(text, foods);
  if (name === "") return null;
  const supabase = createClient();
  const [dishes, target] = await Promise.all([
    supabase
      .from("reference_foods")
      .select("name, kcal, protein_g, measures")
      .eq("kind", "prepared")
      .order("name"),
    supabase
      .from("eater_targets")
      .select("kcal_min, kcal_target, kcal_max, protein_g")
      .eq("eater_id", eaterId)
      .lte("effective_from", date)
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (dishes.error) throw dishes.error;
  if (target.error) throw target.error;
  const day = target.data;
  const normal =
    day &&
    guessMeal(
      "normal",
      {
        kcalMin: day.kcal_min,
        kcalTarget: day.kcal_target,
        kcalMax: day.kcal_max,
        proteinG: day.protein_g,
      },
      slot,
      name,
    );
  return guessTyped(name, foods, z.array(Dish).parse(dishes.data), normal);
}
