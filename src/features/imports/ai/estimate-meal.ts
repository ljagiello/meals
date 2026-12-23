// Eaten out, text only. The model names foods and sizes. Every number comes from USDA survey foods.
import { z } from "zod";

export const EatenOutDraft = z.object({
  items: z
    .array(
      z.object({
        name: z
          .string()
          .describe(
            "One food in plain English, as a food table would call it: 'cheeseburger, fast food', 'french fries'.",
          ),
        count: z.number().describe("How many. 1 if not said."),
        size: z
          .enum(["small", "medium", "large", "not_said"])
          .describe(
            "Only what the text says. Never guess from the restaurant.",
          ),
      }),
    )
    .describe(
      "Only foods the text mentions. Do not add sides, drinks or sauces.",
    ),
});
export type EatenOutDraft = z.infer<typeof EatenOutDraft>;

export type Macros = { kcal: number; proteinG: number };
export type Portion = {
  small: Macros | null;
  medium: Macros;
  large: Macros | null;
};
/** range null = nothing matched: no estimate from the text, guessFromDescription() in plan.ts decides what counts. missing not empty = the range is "at least". */
export type Range = { low: Macros; mid: Macros; high: Macros };
export type Estimate = { range: Range | null; missing: string[] };

/** Placeholder, not measured for typed meals. Used only when the table has no small or large size. */
const SPREAD = 0.35;
const scale = (m: Macros, k: number): Macros => ({
  kcal: m.kcal * k,
  proteinG: m.proteinG * k,
});
const add = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  proteinG: a.proteinG + b.proteinG,
});
const round = (m: Macros): Macros => ({
  kcal: Math.round(m.kcal / 10) * 10,
  proteinG: Math.round(m.proteinG),
});

export function estimateMeal(
  draft: EatenOutDraft,
  /** What one of this food is: "2 burgers" asks for one burger, "6 nuggets" for one nugget. */
  find: (item: EatenOutDraft["items"][number]) => Portion | null,
): Estimate {
  let low: Macros = { kcal: 0, proteinG: 0 },
    mid = low,
    high = low;
  const missing: string[] = [];
  let matched = 0;
  for (const item of draft.items) {
    const p = find(item),
      n = Math.min(Math.max(item.count, 0.25), 60);
    if (p === null) {
      missing.push(item.name);
      continue;
    }
    matched++;
    const m = item.size === "not_said" ? p.medium : (p[item.size] ?? p.medium);
    const open = item.size === "not_said";
    mid = add(mid, scale(m, n));
    low = add(
      low,
      scale(open && p.small !== null ? p.small : scale(m, 1 - SPREAD), n),
    );
    high = add(
      high,
      scale(open && p.large !== null ? p.large : scale(m, 1 + SPREAD), n),
    );
  }
  return {
    range:
      matched === 0
        ? null
        : { low: round(low), mid: round(mid), high: round(high) },
    missing,
  };
}
