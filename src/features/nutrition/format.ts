// How numbers and dates are written on the Nutrition page.
import type { IsoDate } from "@/lib/dates";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const tenth = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "140 g", or "140+ g": at least that much. */
export const grams = (n: number, atLeast = false): string =>
  `${whole.format(n)}${atLeast ? "+" : ""} g`;
export const exactGrams = (n: number): string => `${tenth.format(n)} g`;
/** To the nearest 10, as US labels do: the last digit would only look exact. */
export const calories = (n: number, atLeast = false): string =>
  `${whole.format(Math.round(n / 10) * 10)}${atLeast ? "+" : ""}`;
export const exactCalories = (n: number): string => whole.format(n);

const day = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: "UTC",
  });
  return (date: IsoDate) => format.format(new Date(`${date}T00:00:00Z`));
};
export const weekday = day({ weekday: "short" });
export const monthDay = day({ month: "short", day: "numeric" });
export const fullDay = day({ weekday: "long", month: "short", day: "numeric" });

/** "Dec 15 to 21", "Nov 24 to Dec 21" */
export const dates = (from: IsoDate, to: IsoDate): string =>
  from.slice(0, 7) === to.slice(0, 7)
    ? `${monthDay(from)} to ${Number(to.slice(8))}`
    : `${monthDay(from)} to ${monthDay(to)}`;
