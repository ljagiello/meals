// Numbers typed in from a label -> per 100 g, the way every food is stored. Pure.
import { Per100g, type PrintedNutrient } from "@/domain/drafts";
import { labelToPer100g } from "@/domain/normalize";

export type TypedLabel = {
  /** What the numbers are for, in grams. */
  serving: string;
  kcal: string;
  fatG: string;
  /** As on a US label: fiber included. */
  carbsG: string;
  /** May stay empty: then the food says "fiber not stated". */
  fiberG: string;
  proteinG: string;
};

const number = (text: string): number | null =>
  /^\d+([.,]\d+)?$/.test(text.trim()) ? Number(text.replace(",", ".")) : null;

export function typedToPer100g(
  typed: TypedLabel,
): { per100g: Per100g } | { problem: string } {
  const serving = number(typed.serving);
  if (!serving) return { problem: "Serving: a number of grams." };
  const rows = [
    ["energy", "Calories", typed.kcal, "kcal"],
    ["fat", "Fat", typed.fatG, "g"],
    ["carbs", "Carbs", typed.carbsG, "g"],
    ["protein", "Protein", typed.proteinG, "g"],
  ] as const;
  const nutrients: PrintedNutrient[] = [];
  for (const [nutrient, name, text, unit] of rows) {
    const amount = number(text);
    if (amount === null) return { problem: `${name}: a number, 0 if none.` };
    nutrients.push({
      nutrient,
      amount,
      unit,
      printed: text,
      qualifier: "exact",
    });
  }
  const fiber = number(typed.fiberG);
  if (fiber === null && typed.fiberG.trim())
    return { problem: "Fiber: a number, or empty." };
  if (fiber !== null)
    nutrients.push({
      nutrient: "fiber",
      amount: fiber,
      unit: "g",
      printed: typed.fiberG,
      qualifier: "exact",
    });
  const { per100g } = labelToPer100g(
    {
      // Without fiber nothing can be subtracted from the carbs, and nothing may be claimed about it.
      labelFormat: fiber === null ? "eu" : "us",
      basis: "per_serving",
      servingSize: serving,
      servingUnit: "g",
      servingText: null,
      nutritionFor: "as_sold",
      nutrients,
      otherColumn: { basis: "none", nutrients: [] },
    },
    null,
  );
  const checked = Per100g.safeParse(per100g);
  if (!checked.success || heavy(checked.data))
    return { problem: `These numbers don’t fit into ${serving} g.` };
  return { per100g: checked.data };
}
/** The database refuses more than 105 g of nutrients in 100 g of food. */
const heavy = (food: Per100g): boolean =>
  food.proteinG + food.carbsG + food.fatG + (food.fiberG ?? 0) > 105;
