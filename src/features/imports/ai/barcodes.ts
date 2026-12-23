import { isValidGtin } from "./checks.ts";

/** What a review may save: the digits as printed, or null for unreadable and store-made codes, which the database refuses. */
export const barcodeToSave = (printed: string | null): string | null =>
  printed !== null && lookupCodes(printed).length > 0
    ? printed.replace(/\D/g, "")
    : null;

/** UPC-E (8 printed digits, starts with 0 or 1) -> UPC-A. */
function expandUpcE(c: string): string | null {
  if (!/^[01]\d{7}$/.test(c)) return null;
  const [n, d, k] = [c[0] ?? "", c.slice(1, 7), c[7] ?? ""],
    l = d[5] ?? "";
  const body = "012".includes(l)
    ? `${d.slice(0, 2)}${l}0000${d.slice(2, 5)}`
    : l === "3"
      ? `${d.slice(0, 3)}00000${d.slice(3, 5)}`
      : l === "4"
        ? `${d.slice(0, 4)}00000${d[4]}`
        : `${d.slice(0, 5)}0000${l}`;
  const upcA = n + body + k;
  return isValidGtin(upcA) ? upcA : null;
}

/** Codes to try, best first. Empty = unreadable, or a store-internal code (weighed meat, deli, cheese). */
export function lookupCodes(printed: string): string[] {
  const c = printed.replace(/\D/g, "");
  const internal =
    (c.length === 12 && c.startsWith("2")) ||
    (c.length === 13 && (/^2/.test(c) || c.startsWith("02")));
  if (internal) return [];
  const direct = isValidGtin(c) ? [c.length === 12 ? `0${c}` : c] : [];
  const expanded = c.length === 8 ? expandUpcE(c) : null;
  return [...direct, ...(expanded === null ? [] : [`0${expanded}`])];
}
