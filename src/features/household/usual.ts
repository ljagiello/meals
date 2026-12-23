// Who usually eats which meal elsewhere, such as a school lunch. Pure.
import { SLOTS, type Slot } from "@/domain/drafts";
import type { Json } from "@/domain/rpc";
import { addDays, type IsoDate } from "@/lib/dates";

export type Size = "small" | "normal" | "big";
/** 1 = Monday, as in the database. */
export type AwayMeal = { weekday: number; slot: Slot };
/** One size for all of a person's meals elsewhere. */
export type Usual = { away: AwayMeal[]; size: Size };
export const ALWAYS_HERE: Usual = { away: [], size: "normal" };

export const SIZES: Size[] = ["small", "normal", "big"];
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
export const SLOT_NAME: Record<Slot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

// 5 January 2026 was a Monday.
const nameOf = (weekday: number, style: "short" | "long") =>
  new Intl.DateTimeFormat("en-US", { weekday: style, timeZone: "UTC" }).format(
    new Date(`${addDays("2026-01-04", weekday)}T00:00:00Z`),
  );
export const shortDay = (weekday: number) => nameOf(weekday, "short");
export const longDay = (weekday: number) => nameOf(weekday, "long");

export const isAway = ({ away }: Usual, meal: AwayMeal) =>
  away.some((m) => m.weekday === meal.weekday && m.slot === meal.slot);

export const toggled = (usual: Usual, meal: AwayMeal): Usual => ({
  ...usual,
  away: isAway(usual, meal)
    ? usual.away.filter(
        (m) => m.weekday !== meal.weekday || m.slot !== meal.slot,
      )
    : [...usual.away, meal],
});

/** "Lunch, Mon to Fri", "Dinner, Tue, Thu" or, when it is more than one kind of meal, "6 meals". Empty = always here. */
export function summary({ away }: Usual): string {
  const slots = SLOTS.filter((slot) => away.some((m) => m.slot === slot));
  const [slot, another] = slots;
  if (!slot) return "";
  if (another) return `${away.length} meals`;
  const days = away.map((m) => m.weekday).sort();
  const first = days[0] ?? 1;
  const inARow = days.every((day, i) => day === first + i);
  if (days.length === 7) return `${SLOT_NAME[slot]}, every day`;
  if (days.length > 2 && inARow)
    return `${SLOT_NAME[slot]}, ${shortDay(first)} to ${shortDay(first + days.length - 1)}`;
  return days.length > 3
    ? `${SLOT_NAME[slot]}, ${days.length} days`
    : `${SLOT_NAME[slot]}, ${days.map(shortDay).join(", ")}`;
}

/** What set_usual_meals() and setup_eaters() read. Always the whole set: a meal that is missing is eaten at home. */
export const usualJson = ({ away, size }: Usual): Json[] =>
  away.map((meal) => ({ ...meal, size }));

export type UsualRow = {
  eater_id: string;
  weekday: number;
  slot: string;
  effective_from: IsoDate;
  is_away: boolean;
  size: string | null;
};
/** Each cell has versions by date. The latest one up to `today` counts. */
export function usualOf(
  rows: UsualRow[],
  eaterId: string,
  today: IsoDate,
): Usual {
  const latest = new Map<string, UsualRow>();
  for (const row of rows) {
    if (row.eater_id !== eaterId || row.effective_from > today) continue;
    const key = `${row.weekday} ${row.slot}`;
    const known = latest.get(key);
    if (!known || known.effective_from < row.effective_from)
      latest.set(key, row);
  }
  const away = [...latest.values()].filter((row) => row.is_away);
  return {
    away: away.flatMap(({ weekday, slot }) => {
      const known = SLOTS.find((s) => s === slot);
      return known ? [{ weekday, slot: known }] : [];
    }),
    size: SIZES.find((size) => size === away[0]?.size) ?? "normal",
  };
}
