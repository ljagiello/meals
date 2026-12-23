// What the app sends to save_plan(), replace_meal(), the intake functions and setup_eaters(), and rough guesses for meals eaten elsewhere.
import { z } from "zod";
import { SLOTS, type Slot } from "./drafts.ts";
import { type DayTarget, SLOT_SHARE } from "./portioning.ts";

const slot = z.enum(SLOTS),
  date = z.iso.date();
/** Always a range, always shown as "about". missingCount = foods in a description that no table knows: "at least". Nothing known = no guess at all. */
export const MealGuess = z
  .object({
    name: z.string().min(1).max(160),
    source: z.enum(["size", "description", "typed"]),
    kcalLow: z.number().min(0),
    kcal: z.number(),
    kcalHigh: z.number().max(5000),
    proteinLow: z.number().min(0),
    proteinG: z.number(),
    proteinHigh: z.number().max(400),
    missingCount: z.number().int().min(0),
  })
  .refine(
    (g) =>
      g.kcalLow <= g.kcal &&
      g.kcal <= g.kcalHigh &&
      g.proteinLow <= g.proteinG &&
      g.proteinG <= g.proteinHigh,
    { message: "Low, middle and high are out of order" },
  );
export type MealGuess = z.infer<typeof MealGuess>;

/** The meal as this phone's screen shows it. The database refuses the tap if the other phone changed it meanwhile. */
export const MealSeen = z.object({
  recipeId: z.uuid().nullable(),
  title: z.string(),
  date,
  slot,
  status: z.enum(["planned", "cooked", "cancelled"]),
});
export type MealSeen = z.infer<typeof MealSeen>;
/** The same with who was at the table. Every write that stores a whole meal needs it, or it brings back somebody who just left. */
export const TableSeen = MealSeen.extend({ eating: z.array(z.uuid()) });
export type TableSeen = z.infer<typeof TableSeen>;

/** Per 100 g cooked. More than this is a broken weight, and more than the database column holds. */
const per100 = (max: number) => z.number().min(0).max(max);
/** One planned meal. The numbers come from portioning.ts and component_nutrition, the ids from the phone. */
export const PlannedMealInput = z.object({
  id: z.uuid(),
  date,
  slot,
  recipeId: z.uuid().nullable(),
  title: z.string().min(1),
  leftoverOf: z.uuid().nullable(),
  isPinned: z.boolean(),
  extraServings: z.number().min(0).max(20),
  /** The meal as it was on the screen; null for a new one. Needed to move it or to change its dish. */
  expected: TableSeen.nullable(),
  eaters: z.array(
    z.object({
      eaterId: z.uuid(),
      status: z.enum(["eating", "away"]),
      estimate: MealGuess.nullable(),
    }),
  ),
  /** Per 100 g cooked. fiberPartial = some ingredient does not state its fiber. */
  components: z.array(
    z.object({
      /** null = the recipe does not have this part any more; the meal keeps it. */
      recipeComponentId: z.uuid().nullable(),
      position: z.number().int(),
      name: z.string(),
      role: z.enum(["protein", "carb", "veg", "sauce", "mixed"]),
      batchFactor: z.number().min(0.001).max(999),
      cookedG: z.number().min(0.1).max(1e6),
      cookedGMeasured: z.boolean(),
      kcal: per100(9999),
      proteinG: per100(999),
      carbsG: per100(999),
      fatG: per100(999),
      fiberG: per100(999),
      fiberPartial: z.boolean(),
      missingCount: z.number().int().min(0),
    }),
  ),
  portions: z.array(
    z.object({
      position: z.number().int(),
      eaterId: z.uuid(),
      grams: z.number().min(0).max(99999),
      isLocked: z.boolean(),
    }),
  ),
  boosters: z.array(
    z.object({
      eaterId: z.uuid(),
      productId: z.uuid(),
      grams: z.number().min(0.1).max(9999),
    }),
  ),
});
export type PlannedMealInput = z.infer<typeof PlannedMealInput>;

/** Numbers someone typed in, e.g. from a menu. Carbs as printed, fiber included. */
export const TypedMeal = z.object({
  name: z.string().min(1).max(160),
  source: z.literal("typed"),
  kcal: z.number().min(0),
  proteinG: z.number().min(0),
  carbsG: z.number().min(0).nullable(),
  fatG: z.number().min(0).nullable(),
});

/** changed: grams per part ("ate less" is computed here, no factor is stored). elsewhere: a guess, typed numbers, or no items = amount unknown. */
export const IntakeEntry = z.object({
  eaterId: z.uuid(),
  status: z.enum(["as_planned", "changed", "skipped", "elsewhere", "unknown"]),
  title: z.string().max(160).nullable(),
  note: z.string().max(200).nullable(),
  /** When a record that comes back was made. */
  at: z.string().optional(),
  items: z.array(
    z.union([
      /** A part by its place in the dish: change_meal() finds the id. */
      z.object({
        position: z.number().int(),
        grams: z.number().min(0),
        /** The plate these grams were worked out from. If it has another weight by now, the amount follows it. */
        of: z.number().positive().optional(),
      }),
      z.object({ productId: z.uuid(), grams: z.number().min(0) }),
      TypedMeal,
      MealGuess,
    ]),
  ),
});
export type IntakeEntry = z.infer<typeof IntakeEntry>;

export const UsualAway = z.object({
  weekday: z.number().int().min(1).max(7),
  slot,
  estimate: MealGuess.nullable(),
}); // 1 = Monday
export const SetupEater = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(40),
  isMe: z.boolean(),
  targetMode: z.enum(["range", "floor"]),
  target: z
    .object({
      kcalMin: z.number(),
      kcalTarget: z.number(),
      kcalMax: z.number().nullable(),
      proteinG: z.number(),
      carbsG: z.number().nullable(),
      fatG: z.number().nullable(),
      fiberG: z.number().nullable(),
      reviewOn: date.nullable(),
    })
    .nullable(),
  usuallyAway: z.array(UsualAway),
});
export type SetupEater = z.infer<typeof SetupEater>;

/** Small, Normal, Big for a meal eaten elsewhere: this person's own usual meal at that time, +-25 %; 10 to 20 % of the calories from protein. The lead's judgement, not a source. Same numbers as private.normal_meal(). */
export const GUESS_SIZE = { small: 0.7, normal: 1, big: 1.5 } as const;
export function guessMeal(
  size: keyof typeof GUESS_SIZE,
  day: DayTarget,
  at: Slot,
  name: string,
): MealGuess {
  const mid = day.kcalTarget * SLOT_SHARE[at] * GUESS_SIZE[size],
    half = (x: number): number => Math.round(x + 1e-9),
    ten = (x: number): number => half(x / 10) * 10,
    protein = (kcal: number, share: number): number => half((kcal * share) / 4);
  return MealGuess.parse({
    name,
    source: "size",
    kcalLow: ten(mid * 0.75),
    kcal: ten(mid),
    kcalHigh: ten(mid * 1.25),
    proteinLow: protein(mid * 0.75, 0.1),
    proteinG: protein(mid, 0.15),
    proteinHigh: protein(mid * 1.25, 0.2),
    missingCount: 0,
  });
}
type Size = { kcal: number; proteinG: number };
/**
 * From a typed description (estimate-meal.ts). Every food found: what was found counts, also when it is small. Some found: the larger of that and a normal meal.
 * None found: a normal meal. The typed words stay as its name. null only if nothing was found and the person has no target yet.
 */
export function guessFromDescription(
  e: { range: { low: Size; mid: Size; high: Size } | null; missing: string[] },
  name: string,
  normal: MealGuess | null,
): MealGuess | null {
  if (
    e.range === null ||
    (e.missing.length > 0 && normal !== null && normal.kcal > e.range.mid.kcal)
  )
    return normal && { ...normal, name };
  const { low, mid, high } = e.range;
  return MealGuess.parse({
    name,
    source: "description",
    kcalLow: low.kcal,
    kcal: mid.kcal,
    kcalHigh: high.kcal,
    proteinLow: low.proteinG,
    proteinG: mid.proteinG,
    proteinHigh: high.proteinG,
    missingCount: e.missing.length,
  });
}
