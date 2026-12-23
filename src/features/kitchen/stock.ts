// What is at home, as the screens show it. Pure: no React, no database.

import type { Location, StockAmount } from "@/domain/drafts";
import { nameOfOne } from "@/domain/step-text";
import { type IsoDate, todayIn } from "@/lib/dates";

export const PLACES: { location: Location; name: string }[] = [
  { location: "fridge", name: "Fridge" },
  { location: "freezer", name: "Freezer" },
  { location: "cupboard", name: "Cupboard" },
];

/** The stored form of an amount. Undo puts exactly this back. */
export type StockState = {
  amount: number | null;
  unit: string | null;
  level: string | null;
  pack_g: number | null;
  is_rough: boolean;
  at_least_g: number | null;
  needs_check: boolean;
  last_seen_at: string;
  counted_at: string;
};

export type FoodInfo = {
  id: string;
  name: string;
  aisle: string;
  foodGroup: string;
  packG: number | null;
  pieceG: number | null;
  densityGPerMl: number | null;
};

/** One food at one place. */
export type StockRow = {
  food: FoodInfo;
  location: Location;
  /** null = nothing was ever written down for this place. */
  state: StockState | null;
  isLow: boolean;
  /** Not seen for a long time, or nobody can say any more whether it is there. */
  isStale: boolean;
};

export const isThere = (row: StockRow): boolean =>
  row.state !== null && row.state.amount !== 0;

const trim = (n: number): string => n.toFixed(1).replace(/\.0$/, "");

/** US units, because that is what the packs say. */
function weight(g: number, density: number | null): string {
  if (density === null)
    return g >= 340 ? `${trim(g / 453.6)} lb` : `${Math.round(g / 28.35)} oz`;
  const flOz = g / density / 29.57;
  return flOz >= 32
    ? `${trim(flOz / 128)} gal`
    : `${Math.max(1, Math.round(flOz))} fl oz`;
}

function packs(n: number): string {
  if (n < 0.3) return "low";
  if (n < 0.75) return "half";
  const halves = Math.round(n * 2);
  return halves % 2 ? `${(halves - 1) / 2}½` : String(halves / 2);
}

/** The left column: a number, "half" or "low". Empty = it is there, nobody counted, which is the normal case. */
export function amountText({ food, state, isLow }: StockRow): string {
  if (!state || state.amount === 0) return "";
  if (state.amount === null)
    return state.level === "half" || state.level === "low" ? state.level : "";
  const packG = state.pack_g ?? food.packG;
  if (state.unit === "pack") return packs(state.amount);
  const pieces = piecesOf(food, state);
  if (pieces !== null) return pieces < 0.5 ? "low" : String(Math.round(pieces));
  if (isLow) return "low";
  if (food.aisle === "canned" && packG) return packs(state.amount / packG);
  return weight(state.amount, food.densityGPerMl);
}

/** How many there are, if this food is counted by the piece and not in packs or by weight. */
const piecesOf = (food: FoodInfo, { amount, unit }: StockState) =>
  amount === null || unit === "pack"
    ? null
    : unit === "piece"
      ? amount
      : food.pieceG
        ? amount / food.pieceG
        : null;

/** The name beside the amount: "1" and "Lemon", "2" and "Lemons". One pack of mushrooms, or a bunch of chives, is not one of them. */
export function nameText(row: StockRow): string {
  const { food, state } = row;
  const isBunch = food.pieceG !== null && food.pieceG === food.packG;
  return state &&
    piecesOf(food, state) !== null &&
    !isBunch &&
    amountText(row) === "1"
    ? nameOfOne(food.name)
    : food.name;
}

// ---- the four answers ------------------------------------------------------------------------------------------------

export const LEVELS = ["Plenty", "Half", "Low", "Gone"] as const;
export type Level = (typeof LEVELS)[number];

const amount = (a: Partial<StockAmount>): StockAmount => ({
  amount: null,
  unit: null,
  level: null,
  packG: null,
  isRough: true,
  ...a,
});
/** It is there. An amount known from before stays. */
export const THERE = amount({});

/** The answer that is true now, for the check in the sheet. */
export function levelOf({ state }: StockRow): Level | null {
  if (!state) return null;
  if (state.amount === 0) return "Gone";
  if (state.level === "full") return "Plenty";
  if (state.level === "half") return "Half";
  return state.level === "low" ? "Low" : null;
}

/** What to send. "Plenty" keeps a number somebody counted: two pounds of rice do not turn into "one pack". */
export function levelAmount(row: StockRow, level: Level): StockAmount {
  if (level === "Gone") return amount({ amount: 0, unit: "g", isRough: false });
  if (level === "Half") return amount({ level: "half" });
  if (level === "Low") return amount({ level: "low" });
  const counted = row.state?.amount ?? 0;
  return counted > 0 && !row.isLow ? THERE : amount({ level: "full" });
}

/** The row as the database will have it after set_stock(), so the screen can show it at once and Undo knows what to expect. */
export function afterSet(
  { state }: StockRow,
  a: StockAmount,
  now: string,
): StockState {
  const says = a.amount !== null || a.level !== null;
  const known =
    state !== null &&
    ((state.amount !== null && state.amount > 0) || state.level !== null);
  if (!says && known)
    return { ...state, needs_check: false, last_seen_at: now };
  return {
    amount: a.amount,
    unit: a.unit,
    level: a.level,
    pack_g: a.packG ?? state?.pack_g ?? null,
    is_rough: a.isRough,
    at_least_g: null,
    needs_check: false,
    last_seen_at: now,
    counted_at: now,
  };
}

// ---- when it was seen --------------------------------------------------------------------------------------------------

export function daysSince(
  time: string,
  today: IsoDate,
  timeZone: string,
): number {
  const day = todayIn(timeZone, new Date(time));
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / 864e5));
}

export function agoText(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return days < 60
    ? `${Math.floor(days / 7)} weeks ago`
    : `${Math.floor(days / 30)} months ago`;
}

// ---- the page -----------------------------------------------------------------------------------------------------------

/** After this many days fresh food moves to "Use soon", and food the coming meals count on is asked about. Judgment, adjust after use. */
export const OLD_AFTER_DAYS = 3;

/** Days after which the database calls food "not seen for a while". Same numbers as stock_amounts.is_stale. */
const LONG_AGO: Record<Location, number> = {
  fridge: 7,
  freezer: 60,
  cupboard: 60,
};

/**
 * "Still there?": a new food from a crowded shelf, food that meals used up by now, or food nobody saw for a while.
 * Food the coming meals may need more of is asked about earlier. Never on the day somebody saw it, and "low" is an answer, not a doubt.
 */
function isInDoubt(
  { state, isStale, location }: StockRow,
  days: number,
  need: Need | undefined,
): boolean {
  if (!state || state.needs_check) return state !== null;
  if (days === 0) return false;
  if (state.level === "low") return days >= LONG_AGO[location];
  return isStale || (need?.state === "check" && days >= OLD_AFTER_DAYS);
}

/** The answer of home_check() for one food of the coming meals. */
export type Need = { needG: number; state: string };

export type HomeLine = {
  row: StockRow;
  /** "Still there?" */
  ask: boolean;
  /** One small remark on the right. */
  note: string | null;
};
export type HomeSection = { name: string; lines: HomeLine[] };

const FRESH = ["produce", "meat_fish", "dairy_eggs", "bakery"];
const isFresh = ({ food, location }: StockRow): boolean =>
  food.foodGroup !== "eggs" &&
  (location === "fridge"
    ? FRESH.includes(food.aisle)
    : location === "cupboard" && food.aisle === "bakery");

/**
 * "Use soon", then the places. Every food stands on the page once.
 * Use soon: fresh food that no coming meal uses. First what was bought for a meal that is canceled, then the rest by how long ago it was seen.
 */
export function homeSections(
  rows: StockRow[],
  needs: Map<string, Need>,
  notNeeded: Set<string>,
  today: IsoDate,
  timeZone: string,
): HomeSection[] {
  const soon: (HomeLine & { days: number; bought: boolean })[] = [];
  const places = new Map<Location, HomeLine[]>();
  for (const row of rows) {
    if (!row.state || !isThere(row)) continue;
    const days = daysSince(row.state.last_seen_at, today, timeZone);
    const need = needs.get(row.food.id);
    const ask = isInDoubt(row, days, need);
    const bought = notNeeded.has(row.food.id);
    if (
      isFresh(row) &&
      !(need && need.needG > 0) &&
      (bought || days >= OLD_AFTER_DAYS)
    ) {
      const note = bought ? "not needed now" : agoText(days);
      soon.push({ row, ask, note: ask ? null : note, days, bought });
    } else {
      const line = { row, ask, note: null };
      const there = places.get(row.location);
      if (there) there.push(line);
      else places.set(row.location, [line]);
    }
  }
  const byName = (a: HomeLine, b: HomeLine) =>
    a.row.food.name.localeCompare(b.row.food.name);
  soon.sort(
    (a, b) =>
      Number(b.bought) - Number(a.bought) || b.days - a.days || byName(a, b),
  );
  return [
    { name: "Use soon", lines: soon },
    ...PLACES.map(({ location, name }) => ({
      name,
      lines: (places.get(location) ?? []).sort(
        (a, b) => Number(b.ask) - Number(a.ask) || byName(a, b),
      ),
    })),
  ].filter((section) => section.lines.length > 0);
}
