/** ISO calendar date (`YYYY-MM-DD`), as stored in a Postgres `date` column. */
export type IsoDate = string;

/**
 * "Today" for the household. The zone is always explicit: servers run in UTC,
 * and a phone may be set to another zone than the household.
 */
export function todayIn(timeZone: string, now = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The hour at the household's home, 0 to 23. */
export const hourIn = (timeZone: string, now = new Date()): number =>
  Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );

/** Calendar arithmetic in UTC, so a 23- or 25-hour day cannot shift it. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function planDates(start: IsoDate, days: number): IsoDate[] {
  return Array.from({ length: days }, (_, i) => addDays(start, i));
}
