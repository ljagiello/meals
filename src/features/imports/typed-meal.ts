import type { Slot } from "@/domain/drafts";
import type { MealGuess } from "@/domain/plan";

export type TypedFood = {
  name: string;
  count: number;
  size: "small" | "medium" | "large" | "not_said";
};
/** Typed words -> foods. Filled in next. */
export async function readTypedMeal(text: string): Promise<TypedFood[]> {
  return [{ name: text, count: 1, size: "not_said" }];
}
export async function estimateTypedMeal(_meal: {
  text: string;
  foods: TypedFood[];
  eaterId: string;
  date: string;
  slot: Slot;
}): Promise<MealGuess | null> {
  return null;
}
