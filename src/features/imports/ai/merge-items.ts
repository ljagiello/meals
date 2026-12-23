// The model lists items photo by photo. Merging is code's job. Run once before matching, and once after it with productOf.

import type { StockItemDraft } from "../../../domain/drafts.ts";
import { lookupCodes } from "./barcodes.ts";

export type MergedItem = {
  item: StockItemDraft /** Counts seen per row when rows were merged. Review asks: the same pack, or more than one? */;
  seenCounts: (number | null)[];
};

const norm = (s: string | null) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const code = (i: StockItemDraft) =>
  i.barcode === null ? null : (lookupCodes(i.barcode)[0] ?? null);

type ProductOf = (item: StockItemDraft) => string | null;

export function sameThing(
  a: StockItemDraft,
  b: StockItemDraft,
  productOf: ProductOf = () => null,
): boolean {
  const apart =
    a.location !== "unknown" &&
    b.location !== "unknown" &&
    a.location !== b.location; // fridge and freezer stay two rows
  const [pa, pb] = [productOf(a), productOf(b)];
  if (pa !== null && pb !== null) return pa === pb && !apart;
  const [ca, cb] = [code(a), code(b)];
  if (ca !== null && cb !== null) return ca === cb && !apart; // two different valid barcodes are never one product
  if (norm(a.name) !== norm(b.name) || norm(a.brand) !== norm(b.brand))
    return false;
  if (
    a.packSize !== null &&
    b.packSize !== null &&
    (a.packSize !== b.packSize || a.packUnit !== b.packUnit)
  )
    return false;
  return !apart;
}

export function mergeItems(
  items: StockItemDraft[],
  productOf?: ProductOf,
): MergedItem[] {
  const out: MergedItem[] = [];
  for (const next of items) {
    const hit = out.find((o) => sameThing(o.item, next, productOf));
    if (hit === undefined) {
      out.push({ item: next, seenCounts: [next.count] });
      continue;
    }
    const a = hit.item,
      counts = [a.count, next.count].filter((c) => c !== null);
    const sized = a.packSize === null ? next : a;
    hit.item = {
      ...a,
      photoNumbers: [
        ...new Set([...a.photoNumbers, ...next.photoNumbers]),
      ].sort((x, y) => x - y),
      barcode: a.barcode ?? next.barcode,
      label: a.label.length > 0 ? a.label : next.label,
      packSize: sized.packSize,
      packUnit: sized.packUnit,
      location: a.location === "unknown" ? next.location : a.location,
      level: a.level === "unknown" ? next.level : a.level,
      count: counts.length === 0 ? null : Math.max(...counts), // never a silent sum
      // "What is it?" comes first: two photos of an unsure food do not make it certain.
      doubt:
        a.doubt === "identity" || next.doubt === "identity"
          ? "identity"
          : "same_item_twice",
    };
    hit.seenCounts.push(next.count);
  }
  return out;
}

/** More than this many items in one photo = a shelf. Starting value from DECISIONS 29, untested. */
export const SHELF_ITEMS = 5;
/** needsCheck: a new product seen only in shelf photos. `all` = the rows before merging. */
export const startsAsCheck = (
  item: StockItemDraft,
  all: StockItemDraft[],
  isKnown: boolean,
): boolean =>
  !isKnown &&
  item.photoNumbers.every(
    (n) => all.filter((i) => i.photoNumbers.includes(n)).length > SHELF_ITEMS,
  );
