import Link from "next/link";
import { addDays } from "@/lib/dates";
import { dates, fullDay, monthDay, weekday } from "./format";
import { dayHref, nutritionHref, type Period } from "./period";
import { averages, type Day, isKnown } from "./summary";

const TALLEST = 104;
/** Stripes instead of a full color, so that an estimate also looks different without colors. */
const STRIPES = {
  backgroundImage:
    "repeating-linear-gradient(135deg, var(--color-line) 0 3px, transparent 3px 6px)",
};

const value = (proteinG: number, atLeast: boolean): string =>
  `${Math.round(proteinG)}${atLeast ? "+" : ""}`;
const inWords = (day: Day): string =>
  day.proteinG === null
    ? "nothing known"
    : `${day.atLeast ? "at least " : ""}${Math.round(day.proteinG)} g of protein${day.estimated ? ", estimate" : ""}`;

function Bar({
  day,
  max,
  thin = false,
}: {
  day: Day;
  max: number;
  thin?: boolean;
}) {
  return (
    <span
      className={`block ${thin ? "rounded-[3px]" : "rounded-[5px]"} ${day.estimated ? "border border-line" : "bg-line"}`}
      style={{
        height: max > 0 ? ((day.proteinG ?? 0) / max) * TALLEST : 0,
        ...(day.estimated && STRIPES),
      }}
    />
  );
}

/** Protein per day. Every bar opens its day. A day nobody knows anything about has no bar and no number. */
export function WeekBars({
  days,
  person,
  period,
}: {
  days: Day[];
  person: string;
  period: Period;
}) {
  const max = Math.max(...days.map((day) => day.proteinG ?? 0));
  return (
    <ol className="-mx-1 mt-3 mb-1 grid h-40 grid-cols-7 items-end text-center">
      {days.map((day) => (
        <li key={day.date}>
          {day.proteinG !== null ? (
            <Link
              className="block px-1"
              href={dayHref(day.date, { person, ...period })}
              aria-label={`${fullDay(day.date)}: ${inWords(day)}`}
            >
              <span className="small my-0.5 block">
                {value(day.proteinG, day.atLeast)}
              </span>
              <Bar day={day} max={max} />
              <span className="small my-0.5 block">{weekday(day.date)}</span>
            </Link>
          ) : (
            <span className="small my-0.5 block">
              {weekday(day.date)}
              <span className="sr-only">: {inWords(day)}</span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Four weeks. The number above a week is its average, and the week opens in the week view. */
export function MonthBars({
  days,
  person,
  period,
  today,
}: {
  days: Day[];
  person: string;
  period: Period;
  today: string;
}) {
  const max = Math.max(...days.map((day) => day.proteinG ?? 0));
  const weeks = [0, 7, 14, 21].map((start) => days.slice(start, start + 7));
  return (
    <ol className="-mx-1 mt-3 mb-1 grid h-40 grid-cols-4 items-end text-center">
      {weeks.map((week) => {
        const from = week[0]?.date ?? period.from;
        const { proteinG, atLeast } = averages(week);
        const title = dates(from, addDays(from, 6));
        const label = (
          <span className="small my-0.5 block">{monthDay(from)}</span>
        );
        if (proteinG === null)
          return (
            <li key={from}>
              {label}
              <span className="sr-only">nothing known</span>
            </li>
          );
        return (
          <li key={from}>
            <Link
              className="block px-1"
              href={nutritionHref({ person, range: "week", from }, today)}
              aria-label={`${title}: ${atLeast ? "at least " : ""}${Math.round(proteinG)} g of protein a day`}
            >
              <span className="small my-0.5 block">
                {value(proteinG, atLeast)}
              </span>
              <span className="grid grid-cols-7 items-end gap-0.5">
                {week.map((day) => (
                  <Bar key={day.date} day={day} max={max} thin />
                ))}
              </span>
              {label}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** Explains only what is on the chart above it. */
export function BarsKey({ days }: { days: Day[] }) {
  const estimated = days.some((day) => isKnown(day) && day.estimated);
  const atLeast = days.some((day) => isKnown(day) && day.atLeast);
  if (!estimated && !atLeast) return null;
  return (
    <p className="small flex gap-5">
      {estimated ? (
        <span className="flex items-center gap-1.5">
          <span
            className="size-3.5 rounded-[3px] border border-line"
            style={STRIPES}
          />
          Estimate
        </span>
      ) : null}
      {atLeast ? <span>+ At least</span> : null}
    </p>
  );
}
