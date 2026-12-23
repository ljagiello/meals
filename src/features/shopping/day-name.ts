import type { IsoDate } from "@/lib/dates";

const part = (date: IsoDate, what: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...what, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
/** "Tue 22" */
export const dayName = (date: IsoDate): string =>
  `${part(date, { weekday: "short" })} ${part(date, { day: "numeric" })}`;
