// Shopping list display. What to buy is decided by home_check() and sync_shopping_list() in schema.sql, the only place that knows plan and stock.
export type ShopLine = {
  id: string;
  label: string;
  aisle: string;
  storeName: string | null;
  storePosition: number | null;
  source: "plan" | "staple" | "manual";
  state: "buy" | "check";
  isSuggestedStore: boolean;
  needG: number;
  boughtG: number;
  packG: number | null;
  pieceG: number | null;
  densityGPerMl: number | null;
  checkedAt: string | null;
  note: string | null;
  isNeeded: boolean;
};

/** Whole packs of the store shown; 5 % short is fine: 510 g needed is one 500 g pack, not two. Same rule as private.buy_g(). */
export function buyAmount(needG: number, packG: number | null): number {
  return packG === null
    ? needG
    : Math.max(1, Math.ceil(needG / packG - 0.05)) * packG;
}
const short = (n: number): string => n.toFixed(1).replace(/\.0$/, "");
const weight = (g: number, density: number | null): string => {
  if (density === null)
    return g >= 453 ? `${short(g / 453.6)} lb` : `${Math.round(g / 28.35)} oz`;
  const flOz = g / density / 29.57;
  return flOz >= 60 ? `${short(flOz / 128)} gal` : `${Math.round(flOz)} fl oz`;
};
/** The big figure on the line, US units because the shelf uses them. The exact grams stay in the small line. */
export function buyText(
  l: Pick<
    ShopLine,
    "needG" | "boughtG" | "packG" | "pieceG" | "densityGPerMl" | "note"
  >,
): string {
  const g = Math.max(0, l.needG - l.boughtG);
  if (l.note) return l.note;
  if (l.pieceG !== null && l.packG !== null && l.pieceG < l.packG) {
    const n = buyAmount(g, l.packG) / l.packG;
    return `${n} x ${Math.round(l.packG / l.pieceG)} pcs`;
  }
  if (l.packG !== null)
    return `${buyAmount(g, l.packG) / l.packG} x ${weight(l.packG, l.densityGPerMl)}`;
  if (g === 0) return "";
  return l.pieceG !== null
    ? `${Math.max(1, Math.ceil(g / l.pieceG - 0.05))} pcs`
    : weight(g, l.densityGPerMl);
}
/** What a big pack brings beyond the need. It goes to stock when the line is ticked, so the next list knows about it. */
export const surplusG = (
  l: Pick<ShopLine, "needG" | "boughtG" | "packG">,
): number =>
  Math.max(
    0,
    Math.round(
      buyAmount(Math.max(0, l.needG - l.boughtG), l.packG) -
        Math.max(0, l.needG - l.boughtG),
    ),
  );

/** not_needed = bought, but every meal that wanted it was cancelled or replaced. The food is in stock and counts for other meals. */
export type LineView = "check" | "open" | "open_more" | "done" | "not_needed";
/** The phones and the planner never write the same column, so there is nothing to merge: the view is derived. */
export function lineView(
  l: Pick<ShopLine, "state" | "needG" | "boughtG" | "checkedAt" | "isNeeded">,
): LineView {
  if (l.checkedAt === null) return l.state === "check" ? "check" : "open";
  if (!l.isNeeded) return "not_needed";
  return l.boughtG >= 0.95 * l.needG ? "done" : "open_more";
}

const AISLE_ORDER = [
  "produce",
  "bakery",
  "meat_fish",
  "dairy_eggs",
  "dry_goods",
  "canned",
  "spices_sauces",
  "snacks",
  "drinks",
  "frozen",
  "other",
];
/** Store, then aisle. The database gives every line a store, suggested if need be; null only if the household has deleted all its stores. "Look first" and "bought, not needed now" are separate blocks. */
export function groupLines(lines: ShopLine[]): {
  lookFirst: ShopLine[];
  notNeeded: ShopLine[];
  stores: {
    store: string | null;
    aisles: { aisle: string; lines: ShopLine[] }[];
  }[];
} {
  const buy = lines.filter(
      (l) => !["check", "not_needed"].includes(lineView(l)),
    ),
    names = [...new Set(buy.map((l) => l.storeName))];
  const pos = (n: string | null): number =>
    n === null
      ? -1
      : (buy.find((l) => l.storeName === n)?.storePosition ?? 999);
  return {
    lookFirst: lines.filter((l) => lineView(l) === "check"),
    notNeeded: lines.filter((l) => lineView(l) === "not_needed"),
    stores: names
      .sort((a, b) => pos(a) - pos(b) || String(a).localeCompare(String(b)))
      .map((store) => {
        const mine = buy.filter((l) => l.storeName === store);
        return {
          store,
          aisles: AISLE_ORDER.flatMap((aisle) => {
            const x = mine
              .filter((l) => l.aisle === aisle)
              .sort((a, b) => a.label.localeCompare(b.label));
            return x.length ? [{ aisle, lines: x }] : [];
          }),
        };
      }),
  };
}
