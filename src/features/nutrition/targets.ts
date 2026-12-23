// What the planner uses for each person. Pure. Every change is a new version from a date on, so past days keep the numbers they were planned with.
import type { IsoDate } from "@/lib/dates";

export type Target = {
  kcalMin: number;
  kcalTarget: number;
  kcalMax: number | null;
  proteinG: number;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  /** "Look at these numbers again". Never a reminder. */
  reviewOn: IsoDate | null;
};
export type TargetVersion = Target & { from: IsoDate };

/** Room around an adult's calories. */
const ROOM = 150;
const LIMITS = { kcal: [800, 6000], proteinG: [10, 400] } as const;

/** The first-run setup gives this to every adult. 2,000 kcal is the reference on US and EU labels; 100 g is 20% of it. */
export const STARTING_TARGET: Target = {
  kcalMin: 2000 - ROOM,
  kcalTarget: 2000,
  kcalMax: 2000 + ROOM,
  proteinG: 100,
  carbsG: null,
  fatG: null,
  fiberG: null,
  reviewOn: null,
};

/** The version that counts on a day. */
export const inEffect = (
  versions: TargetVersion[],
  date: IsoDate,
): TargetVersion | null =>
  versions
    .filter(({ from }) => from <= date)
    .sort((a, b) => b.from.localeCompare(a.from))[0] ?? null;

/** The next change that is already saved, if any. */
export const upcoming = (
  versions: TargetVersion[],
  date: IsoDate,
): TargetVersion | null =>
  versions
    .filter(({ from }) => from > date)
    .sort((a, b) => a.from.localeCompare(b.from))[0] ?? null;

/** Nobody has chosen these numbers yet: they are not called a goal anywhere. */
export const isStartingValue = (versions: TargetVersion[]): boolean => {
  const [only, ...others] = versions;
  return (
    !only ||
    (others.length === 0 &&
      only.kcalTarget === STARTING_TARGET.kcalTarget &&
      only.proteinG === STARTING_TARGET.proteinG)
  );
};

export type Typed = {
  kcal: string;
  proteinG: string;
  reviewOn: string;
};
const number = (text: string): number =>
  /^\d{1,2},?\d{3}$|^\d+(\.\d+)?$/.test(text.trim())
    ? Number(text.replace(",", ""))
    : Number.NaN;
const within = (n: number, [low, high]: readonly [number, number]): boolean =>
  n >= low && n <= high;

/** null = nothing wrong. */
export function problemWith(typed: Typed): string | null {
  if (!within(number(typed.kcal), LIMITS.kcal))
    return "Calories: a number from 800 to 6,000.";
  if (!within(number(typed.proteinG), LIMITS.proteinG))
    return "Protein: a number from 10 to 400.";
  return null;
}

/**
 * The two typed numbers as a full target. Everything the page does not show stays as it was.
 * "floor": the calories are the lowest amount, and there is never a maximum. "range": the same room around the new number as before.
 */
export function newTarget(
  mode: "range" | "floor",
  typed: Typed,
  old: Target | null,
): Target {
  const kcal = number(typed.kcal);
  const rest = {
    proteinG: number(typed.proteinG),
    carbsG: old?.carbsG ?? null,
    fatG: old?.fatG ?? null,
    fiberG: old?.fiberG ?? null,
    reviewOn: typed.reviewOn || null,
  };
  if (mode === "floor")
    return {
      kcalMin: kcal,
      kcalTarget: old?.kcalMin === kcal ? old.kcalTarget : kcal,
      kcalMax: null,
      ...rest,
    };
  const below = old ? old.kcalTarget - old.kcalMin : ROOM;
  const above = old?.kcalMax ? old.kcalMax - old.kcalTarget : ROOM;
  return {
    kcalMin: Math.max(LIMITS.kcal[0], kcal - below),
    kcalTarget: kcal,
    kcalMax: kcal + above,
    ...rest,
  };
}
