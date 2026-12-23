// The sums behind the Nutrition page. Pure: rows from day_totals(), day_slots() and protein_sources() in, plain numbers out.
import type { IsoDate } from "@/lib/dates";

/** One person's day. null = nothing is known, which is never the same as zero. */
export type Day = {
  date: IsoDate;
  kcal: number | null;
  proteinG: number | null;
  /** Fiber included, as on a US label. null when a part of the day is a guess: guesses have no carbs or fat. */
  carbsG: number | null;
  fatG: number | null;
  proteinLow: number | null;
  proteinHigh: number | null;
  estimated: boolean;
  /** So much food has no nutrition yet that it can matter, or nobody knows what one of the meals was. */
  atLeast: boolean;
  fiberPartial: boolean;
};

/** One meal of one person. */
export type Slot = {
  state: string;
  estimated: boolean;
  kcal: number | null;
};

const PAST_DAYS_NEEDED = 14;
export const USUAL_DAYS = 56;
const MACRO_DAYS_NEEDED = 4;

/** Less food without nutrition than this, for one person on one day or in one serving, cannot matter: a few leaves of basil. */
export const SMALL_G = 15;

/**
 * The days on which food without nutrition can matter, all of it added up. Rows of one person from missing_food().
 * A weight nobody can tell (null) counts too.
 */
export function daysMissingFood(
  rows: { date: IsoDate; grams: number | null }[],
): Set<IsoDate> {
  const perDay = new Map<IsoDate, number>();
  for (const { date, grams } of rows)
    perDay.set(date, (perDay.get(date) ?? 0) + (grams ?? SMALL_G));
  return new Set(
    [...perDay].filter(([, grams]) => grams >= SMALL_G).map(([date]) => date),
  );
}

const mean = (list: number[]): number | null =>
  list.length === 0 ? null : list.reduce((sum, n) => sum + n, 0) / list.length;
const known = (list: (number | null)[]): number[] =>
  list.filter((n) => n !== null);

export const isKnown = (day: Day): boolean => day.proteinG !== null;

/** Averages over the days that have numbers. Days without any are left out, not counted as zero. */
export function averages(days: Day[]) {
  const counted = days.filter(isKnown);
  const macro = (list: (number | null)[]) => {
    const numbers = known(list);
    return numbers.length < MACRO_DAYS_NEEDED ? null : mean(numbers);
  };
  return {
    days: counted.length,
    proteinG: mean(known(counted.map((day) => day.proteinG))),
    kcal: mean(known(counted.map((day) => day.kcal))),
    carbsG: macro(counted.map((day) => day.carbsG)),
    fatG: macro(counted.map((day) => day.fatG)),
    atLeast: counted.some((day) => day.atLeast),
    fiberPartial: counted.some(
      (day) => day.carbsG !== null && day.fiberPartial,
    ),
  };
}

/**
 * The protein of an ordinary day: two of three past days are inside. Rounded outward to 5 g.
 * null with fewer than 14 past days. "Two of three" is our own reading of "usually".
 */
export function usualRange(days: Day[]): { low: number; high: number } | null {
  const sorted = known(days.map((day) => day.proteinG)).sort((a, b) => a - b);
  if (sorted.length < PAST_DAYS_NEEDED) return null;
  const outside = Math.floor(sorted.length / 6); // on each side
  const low = sorted[outside] ?? 0;
  const high = sorted[sorted.length - 1 - outside] ?? 0;
  return { low: Math.floor(low / 5) * 5, high: Math.ceil(high / 5) * 5 };
}

/** Every meal is counted once; an estimate is an estimate, whatever else it is. */
export function coverage(slots: Slot[]) {
  const meals = slots.filter(
    ({ state }) => state !== "none" && state !== "planned",
  );
  const count = { planned: 0, changed: 0, estimated: 0, unknown: 0 };
  for (const { state, estimated, kcal } of meals) {
    if (kcal === null) count.unknown++;
    else if (estimated) count.estimated++;
    else if (state === "assumed" || state === "as_planned") count.planned++;
    else count.changed++;
  }
  return { meals: meals.length, ...count };
}

/** "21 meals, all as planned." or "21 meals: 15 as planned, 4 changed, 2 estimated." */
export function coverageLine(count: ReturnType<typeof coverage>): string {
  const { meals } = count;
  if (count.planned === meals)
    return meals === 1
      ? "1 meal, as planned."
      : `${meals} meals, all as planned.`;
  const parts = [
    [count.planned, "as planned"],
    [count.changed, "changed"],
    [count.estimated, "estimated"],
    [count.unknown, "unknown"],
  ]
    .filter(([n]) => n !== 0)
    .map((part) => part.join(" "));
  return `${meals} ${meals === 1 ? "meal" : "meals"}: ${parts.join(", ")}.`;
}

export type Source = {
  kind: "food" | "dish" | "elsewhere";
  name: string | null;
  proteinG: number;
};

/** The five largest and the rest, in whole percent that add up to 100: the largest remainders are rounded up. */
export function shares(
  sources: Source[],
  shown = 5,
): { name: string; percent: number }[] {
  const total = sources.reduce((sum, source) => sum + source.proteinG, 0);
  if (total <= 0) return [];
  // Two products with the same name, such as eggs from two shops, are one food here.
  const byName = new Map<string, number>();
  for (const { kind, name, proteinG } of sources) {
    const shownName = kind === "elsewhere" ? "Meals elsewhere" : (name ?? "");
    byName.set(
      shownName,
      (byName.get(shownName) ?? 0) + (proteinG * 100) / total,
    );
  }
  const sorted = [...byName].sort(([, a], [, b]) => b - a);
  const parts = sorted.slice(0, shown);
  const rest = sorted.slice(shown).reduce((sum, [, exact]) => sum + exact, 0);
  if (rest > 0) parts.push(["Everything else", rest]);
  const left =
    100 - parts.reduce((sum, [, exact]) => sum + Math.floor(exact), 0);
  const roundedUp = new Set(
    [...parts].sort(([, a], [, b]) => (b % 1) - (a % 1)).slice(0, left),
  );
  return parts.map((part) => ({
    name: part[0],
    percent: Math.floor(part[1]) + (roundedUp.has(part) ? 1 : 0),
  }));
}
