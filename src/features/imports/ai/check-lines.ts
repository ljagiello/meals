// What a model made of an ingredient line, compared with the line itself. A page or a photo can tell a model to write anything,
// so an amount that does not stand in the line is never taken over: the line's own amount stands, and a person is asked.

import { cut } from "../../../domain/clean-text.ts";
import type { RecipeIngredientDraft, Unit } from "../../../domain/drafts.ts";
import { nameKey, nameWords } from "../alias.ts";
import {
  type Amount,
  amountsIn,
  measureOf,
  parseIngredientLine,
  unitsIn,
} from "./ingredient-line.ts";

type Row = Omit<RecipeIngredientDraft, "state">;

const isNear = (a: number, b: number) =>
  Math.abs(a - b) <= 0.05 * Math.max(a, b);
/** Units that count parts of a food or more than one of it. */
const COUNTS_PARTS = new Set<Unit>(["clove", "slice", "bunch", "handful"]);
const isPack = (unit: Unit) => unit === "can" || unit === "pack";

/** The same amount, also in another unit: 0.25 cup is 4 tablespoons. */
function isSame(row: Amount, stated: Amount, written: Set<Unit>): boolean {
  const [a, b] = [measureOf(row), measureOf(stated)];
  if (a && b) return a.in === b.in && isNear(a.size, b.size);
  if (a || b || !isNear(row.quantity, stated.quantity)) return false;
  return (
    row.unit === stated.unit ||
    (isPack(row.unit) && isPack(stated.unit)) ||
    // "3 plump cloves of garlic": the word does not stand right behind the number.
    (stated.unit === "piece" && written.has(row.unit))
  );
}

/** Does the line say this amount? */
export function isStated(
  row: { quantity: number | null; unit: Unit },
  line: string,
): boolean {
  const read = parseIngredientLine(line);
  const { quantity, unit } = row;
  if (quantity === null || quantity <= 0 || unit === "to_taste")
    return (
      !read?.quantity || read.unit === "pinch" || /\bto taste\b/i.test(line)
    );
  // "2 garlic cloves" are not two pieces of garlic.
  if (unit === "piece" && read?.quantity && COUNTS_PARTS.has(read.unit))
    return false;
  const written = unitsIn(line);
  return [
    ...(read?.quantity ? [{ quantity: read.quantity, unit: read.unit }] : []),
    ...amountsIn(line),
  ].some((stated) => isSame({ quantity, unit }, stated, written));
}

/** The row with the amount of its line, and with a question. */
function asked<R extends Row>(row: R, line: string | null): R {
  const read = line === null ? null : parseIngredientLine(line);
  return {
    ...row,
    originalText: line ?? "",
    quantity: read?.quantity ?? null,
    unit: read?.quantity ? read.unit : "to_taste",
    gramsPerUnitEstimate: null,
    unclear: true,
  };
}

/** A row whose amount is not the one of its line gets the line's amount and a question. */
export const checkAmount = <R extends Row>(row: R): R =>
  isStated(row, row.originalText) ? row : asked(row, row.originalText);

/**
 * Rows that come from one line. "Salt and pepper" may become two rows, each with a name from the line. Any other second row is
 * something that the line does not say: it keeps its name, loses its amount, and a person is asked. `times` = how often the line stands there.
 */
export function checkShared<R extends Row>(
  rows: R[],
  line: string,
  times = 1,
): R[] {
  if (rows.length < 2) return rows;
  const words = new Set(nameWords(line));
  const keys = rows.map((row) => nameKey(row.name));
  const isOneFood = new Set(keys).size === 1;
  return rows.map((row, i) => {
    const what = nameWords(row.name.split(",")[0] ?? "").at(-1);
    const isNamed = isOneFood || (what !== undefined && words.has(what));
    // "Sól i pieprz": without an amount nothing can go wrong.
    const isHarmless = row.quantity === null && !/\d/.test(line);
    const isAgain =
      keys.slice(0, i).filter((key) => key === keys[i]).length >= times;
    return (isNamed || isHarmless) && !isAgain
      ? row
      : {
          ...row,
          quantity: null,
          unit: "to_taste" as const,
          gramsPerUnitEstimate: null,
          unclear: true,
        };
  });
}

type Token = { text: string; isFirst: boolean; line: number };
const FRACTION = /([½⅓⅔¼¾⅛⅜⅝⅞])/g;
const withoutListNumber = (line: string) =>
  line.replace(/^\s*\d{1,2}[.)]\s+/, "").trim();
/** Words and numbers only, so that bullets, quotes and "½" for "1/2" make no difference. */
const tokensOf = (text: string): Token[] =>
  text.split("\n").flatMap((line, at) =>
    (
      withoutListNumber(line)
        .replace(FRACTION, " $1")
        .normalize("NFKC")
        .replaceAll("⁄", "/")
        .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
        .toLowerCase()
        .match(/\d+(?:[.,/]\d+)*|\p{L}+/gu) ?? []
    ).map((token, i) => ({ text: token, isFirst: i === 0, line: at })),
  );
const isNumber = (token: string | undefined) => /^\d/.test(token ?? "");

/** Finds the lines that a model says it copied from a text. */
export function linesOf(source: string) {
  const all = tokensOf(source);
  const lines = source.split("\n").map(withoutListNumber);
  /** How often this stands in the text. "1/2 cup" does not stand in "2 1/2 cups". */
  const timesFound = (copied: string) => {
    const wanted = tokensOf(copied.replaceAll("\n", " ")).map((t) => t.text);
    if (wanted.length === 0) return 0;
    let times = 0;
    for (let at = 0; at + wanted.length <= all.length; at++) {
      if (!wanted.every((word, i) => all[at + i]?.text === word)) continue;
      const isCut =
        isNumber(wanted[0]) && !all[at]?.isFirst && isNumber(all[at - 1]?.text);
      if (!isCut) times++;
    }
    return times;
  };
  /** The line that has most words of this one. null = no line has any. */
  const nearest = (copied: string): string | null => {
    const wanted = new Set(
      tokensOf(copied)
        .map((t) => t.text)
        .filter((word) => word.length > 2 && unitsIn(word).size === 0),
    );
    const shared = new Map<number, Set<string>>();
    for (const { text, line } of all)
      if (wanted.has(text))
        shared.set(line, (shared.get(line) ?? new Set()).add(text));
    const [best] = [...shared].toSorted(
      ([a, x], [b, y]) =>
        y.size - x.size || (lines[a]?.length ?? 0) - (lines[b]?.length ?? 0),
    );
    return best ? cut(lines[best[0]] ?? "", 300) : null;
  };
  return { timesFound, nearest };
}

/** Rows read from a text: each must stand in it, say its amount, and use a line only once. */
export function checkAgainst<R extends Row>(source: string, rows: R[]): R[] {
  const text = linesOf(source);
  const uses = Map.groupBy(rows, (row) => nameKey(row.originalText));
  const checked = new Map<R, R>();
  for (const same of uses.values()) {
    const line = same[0]?.originalText ?? "";
    const times = text.timesFound(line);
    const shared = checkShared(same, line, times);
    same.forEach((row, i) => {
      const now = shared[i] ?? row;
      const isExtra = now !== row;
      checked.set(
        row,
        times === 0
          ? asked(row, text.nearest(line))
          : isExtra
            ? now
            : checkAmount(row),
      );
    });
  }
  return rows.map((row) => checked.get(row) ?? row);
}

/** What one of these can weigh, in grams. A model that says 19 kg for an onion is not asked again: nobody knows, so a person is asked. */
const ONE_WEIGHS: Partial<Record<Unit, [number, number]>> = {
  piece: [0.1, 2000],
  slice: [1, 300],
  clove: [0.5, 20],
  can: [20, 3000],
  pack: [1, 3000],
  scoop: [1, 200],
  bunch: [2, 1000],
  handful: [1, 200],
  pinch: [0.01, 3],
};
/** null = no guess, or one that cannot be true. Popped corn weighs 0.03 g per ml, honey 1.4. */
export function saneWeight(unit: Unit, grams: number | null): number | null {
  if (grams === null) return null;
  const measure = measureOf({ quantity: 1, unit });
  const [low, high] = ONE_WEIGHS[unit] ?? [
    (measure?.size ?? 0) * 0.02,
    (measure?.size ?? 0) * 2,
  ];
  return grams >= low && grams <= high ? grams : null;
}
