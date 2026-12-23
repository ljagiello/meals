// Which days the Nutrition page shows, and the addresses that lead there. Pure.
import type { Route } from "next";
import { addDays, type IsoDate } from "@/lib/dates";

/** A month is four whole weeks, so that its weeks are the same ones the week view shows. */
export const DAYS = { week: 7, month: 28 } as const;
export type Range = keyof typeof DAYS;
export type Period = { range: Range; from: IsoDate; to: IsoDate };

export function isDate(text: string | undefined): text is IsoDate {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

/** Only days that are over: the latest period ends yesterday, so today can never pull an average down. */
export function periodOf(
  wish: { range?: string; from?: string },
  today: IsoDate,
): Period {
  const range = wish.range === "month" ? "month" : "week";
  const latest = addDays(today, -DAYS[range]);
  const from = isDate(wish.from) && wish.from < latest ? wish.from : latest;
  return { range, from, to: addDays(from, DAYS[range] - 1) };
}

/** The period before, unless nothing is known from that far back; the one after, unless this is the latest. */
export function around(
  { range, from, to }: Period,
  today: IsoDate,
  first: IsoDate | null,
): { earlier: Period | null; later: Period | null } {
  const move = (days: number): Period =>
    periodOf({ range, from: addDays(from, days) }, today);
  return {
    earlier: first !== null && first < from ? move(-DAYS[range]) : null,
    later: to < addDays(today, -1) ? move(DAYS[range]) : null,
  };
}

type Place = { person: string; range: Range; from: IsoDate };

export const nutritionHref = (
  { person, range, from }: Place,
  today: IsoDate,
): Route => {
  const query = new URLSearchParams({ person, range });
  // Without a date the page shows the latest days, also when it is opened again tomorrow.
  if (from < addDays(today, -DAYS[range])) query.set("from", from);
  return `/nutrition?${query}`;
};

/** One day. It remembers the period it was opened from, for the way back. */
export const dayHref = (date: IsoDate, { person, range, from }: Place): Route =>
  `/nutrition/${date}?${new URLSearchParams({ person, range, from })}` as Route;
