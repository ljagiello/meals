// How the list says which meals an item is for. Pure.
import type { ForMeal, ShopLine } from "@/domain/shopping";
import { addDays, type IsoDate } from "@/lib/dates";

/** A list that was kept overnight still has the meals of yesterday. */
export const comingMeals = (line: ShopLine, today: IsoDate): ForMeal[] =>
  (line.meals ?? []).filter(({ date }) => date >= today);

const format = (date: IsoDate, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...how, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
/** "Tue 22" */
export const dayName = (date: IsoDate): string =>
  `${format(date, { weekday: "short" })} ${format(date, { day: "numeric" })}`;
/** "tonight", "today", "Thu", and "Thu 31" if there is a nearer Thursday. */
function shortWhen({ date, slot }: ForMeal, today: IsoDate): string {
  if (date === today) return slot === "dinner" ? "tonight" : "today";
  return date < addDays(today, 7)
    ? format(date, { weekday: "short" })
    : dayName(date);
}

const NAMED = 2;
/** What belongs together stays in one line. */
const together = (words: string) => words.replaceAll(" ", "\u00a0");
export const FINE = together("fine without it");
/** The small line below an item: "Beef tacos Thu, Chili Sat and 2 more". Empty if somebody typed the item and no meal needs it. */
export function whatForText(line: ShopLine, today: IsoDate): string {
  const meals = comingMeals(line, today);
  if (meals.length === 0) {
    if (!line.isStaple || line.source === "manual") return "";
    return line.state === "check" ? "Always kept" : "Nearly used up";
  }
  const named = meals
    .slice(0, NAMED)
    .map((meal) => `${meal.dish}\u00a0${together(shortWhen(meal, today))}`)
    .join(", ");
  const more = meals.length - NAMED;
  const all = more > 0 ? `${named} ${together(`and ${more} more`)}` : named;
  return meals.every(({ canDoWithout }) => canDoWithout)
    ? `${all}, ${FINE}`
    : all;
}
