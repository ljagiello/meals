// Which days are planned and which are empty. Pure.
import { SLOTS, type Slot } from "@/domain/drafts";
import { addDays, type IsoDate } from "@/lib/dates";
import type { Eater } from "@/lib/household";
import { type Meal, mealAt } from "./meal";
import { openSlots, type UsualMeal } from "./planner";

type Known = { meals: Meal[]; eaters: Eater[]; usual: UsualMeal[] };
/** Nobody plans further ahead than this. */
const HORIZON = 60;
/** From this hour on, today's meal is over. */
const OVER: Record<Slot, number> = { breakfast: 10, lunch: 14, dinner: 24 };
export const isOver = (slot: Slot, hour: number): boolean => hour >= OVER[slot];

/** Nothing is planned, and somebody eats at home. Today is empty when there is no dinner: it is what people still ask for. */
function isEmpty({ meals, eaters, usual }: Known, today: IsoDate, d: IsoDate) {
  if (d === today)
    return openSlots(usual, { eaters, meals }, d, ["dinner"]).length > 0;
  return (
    !meals.some((m) => m.plan.date === d) &&
    openSlots(usual, { eaters, meals }, d).length > 0
  );
}

/** The next days without a plan, at most seven. */
export function emptyDays(known: Known, today: IsoDate): IsoDate[] {
  const days: IsoDate[] = [];
  for (let i = 0; i < HORIZON && days.length < 7; i++) {
    const date = addDays(today, i);
    if (isEmpty(known, today, date)) days.push(date);
  }
  return days;
}

/** The meals to fill on these days. Of today only those that are still ahead. `hour` = the hour at home. */
export const openMeals = (
  { meals, eaters, usual }: Known,
  today: IsoDate,
  days: IsoDate[],
  hour: number,
): { date: IsoDate; slot: Slot }[] =>
  days.flatMap((date) =>
    openSlots(usual, { eaters, meals }, date)
      .filter((slot) => date !== today || !isOver(slot, hour))
      .map((slot) => ({ date, slot })),
  );

export type DayRow = { slot: Slot; meal: Meal | null };
/** What is planned on one day, and the meals nobody planned though somebody eats at home. */
const rowsOf = (
  { meals, eaters, usual }: Known,
  date: IsoDate,
  slots: readonly Slot[] = SLOTS,
): DayRow[] => {
  const open = openSlots(usual, { eaters, meals }, date, slots);
  return slots.flatMap((slot): DayRow[] => {
    const meal = mealAt(meals, date, slot) ?? null;
    return meal || open.includes(slot) ? [{ slot, meal }] : [];
  });
};

/** Today's breakfast and lunch while they are still ahead. The dinner has its place at the top of the page. */
export const stillToday = (
  known: Known,
  today: IsoDate,
  hour: number,
): DayRow[] =>
  known.meals.some((m) => m.plan.date === today)
    ? rowsOf(
        known,
        today,
        SLOTS.filter((slot) => slot !== "dinner" && !isOver(slot, hour)),
      )
    : [];

/** Today as the table on a laptop shows it: also the meals that are over, if there was one, and the dinner. */
export const allOfToday = (
  known: Known,
  today: IsoDate,
  hour: number,
): (DayRow & { isOver: boolean })[] =>
  known.meals.some((m) => m.plan.date === today)
    ? rowsOf(known, today)
        .map((row) => ({ ...row, isOver: isOver(row.slot, hour) }))
        .filter(({ meal, isOver }) => meal || !isOver)
    : [];

/** Seven days stand side by side, more begin a new table below. */
export const inWeeks = <T>(days: T[]): T[][] =>
  Array.from({ length: Math.ceil(days.length / 7) }, (_, i) =>
    days.slice(i * 7, i * 7 + 7),
  );

/**
 * What was on the table, the newest day first, from `since` on. A past meal nobody planned is null: it can still be filled in. Breakfast and
 * lunch of today come when they leave the first page, or when they are eaten. The dinner stays there until midnight.
 */
export function earlierDays(
  known: Known,
  {
    today,
    hour,
    since,
  }: { today: IsoDate; hour: number; since: IsoDate | null },
): { date: IsoDate; rows: DayRow[] }[] {
  const days: { date: IsoDate; rows: DayRow[] }[] = [];
  for (let date = today; since && date >= since; date = addDays(date, -1)) {
    const rows = rowsOf(known, date).filter(
      ({ slot, meal }) =>
        date !== today ||
        (slot !== "dinner" &&
          (isOver(slot, hour) || meal?.status === "cooked")),
    );
    if (rows.length > 0) days.push({ date, rows });
  }
  return days;
}

/** The days from tomorrow on, and among them the first empty one. A meal is null if nobody planned it. */
export function comingDays(
  known: Known,
  today: IsoDate,
): { date: IsoDate; rows: DayRow[] | "empty" }[] {
  const { meals } = known;
  const firstEmpty = emptyDays(known, today).find((date) => date !== today);
  const last =
    meals
      .map((m) => m.plan.date)
      .sort()
      .at(-1) ?? "";
  const days: { date: IsoDate; rows: DayRow[] | "empty" }[] = [];
  for (let i = 1; i <= HORIZON; i++) {
    const date = addDays(today, i);
    if (date === firstEmpty) days.push({ date, rows: "empty" });
    else if (meals.some((m) => m.plan.date === date))
      days.push({ date, rows: rowsOf(known, date) });
    else if (date > last && (!firstEmpty || date > firstEmpty)) break;
  }
  return days;
}

/** Where a dish can go: every coming meal of that kind, and the first empty day. */
export function placesFor(
  known: Known,
  today: IsoDate,
  slot: Slot,
): { date: IsoDate; meal: Meal | null }[] {
  const { meals, eaters, usual } = known;
  const firstEmpty = emptyDays(known, today).find((date) => date !== today);
  const last =
    meals
      .map((m) => m.plan.date)
      .sort()
      .at(-1) ?? today;
  const places: { date: IsoDate; meal: Meal | null }[] = [];
  for (let i = 0; i < HORIZON; i++) {
    const date = addDays(today, i);
    const meal = mealAt(meals, date, slot) ?? null;
    const isOpen =
      (date <= last || date === firstEmpty) &&
      openSlots(usual, { eaters, meals }, date, [slot]).length > 0;
    // What somebody recorded is eaten already.
    if (meal ? meal.status !== "cooked" : isOpen) places.push({ date, meal });
  }
  return places;
}
