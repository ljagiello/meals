// Recipes in grams or in pounds and ounces, as the household likes. Only for reading: what is saved stays as somebody wrote it. Pure.
import type { Unit } from "./drafts.ts";
import { MASS, VOLUME_ML } from "./normalize.ts";
import { amountText, NUMBER, parseNumber, UNIT_WORDS } from "./step-text.ts";

export const RECIPE_UNITS = ["metric", "us"] as const;
export type RecipeUnits = (typeof RECIPE_UNITS)[number];
/** null = as written: where a recipe is typed, or compared with its photo. */
export type ShownUnits = RecipeUnits | null;

/** Whose units these are. Cups and spoons belong to both. */
const SYSTEM: Partial<Record<Unit, RecipeUnits>> = {
  g: "metric",
  kg: "metric",
  ml: "metric",
  l: "metric",
  oz: "us",
  lb: "us",
  fl_oz: "us",
};

const toStep = (n: number, step: number) =>
  Math.max(step, Math.round(n / step) * step);
const isNear = (a: number, b: number, tolerance: number) =>
  Math.abs(a - b) <= tolerance * b;

/* ---------- one amount: what a kitchen scale or a cup can measure ---------- */

const inOunces = (g: number): number => {
  const oz = g / 28.35;
  return toStep(oz, oz < 1 ? 0.1 : oz < 4 ? 0.25 : 0.5);
};
const usWeight = (g: number): [number, "lb" | "oz"] =>
  g / 28.35 >= 15.75 ? [toStep(g / 453.6, 0.1), "lb"] : [inOunces(g), "oz"];

const PARTS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
/** null = not close enough to a cup, a half, a third or a quarter. */
function inCups(ml: number): number | null {
  const cups = ml / 240;
  const whole = Math.floor(cups);
  const [best = 0] = PARTS.map((part) => whole + part).toSorted(
    (a, b) => Math.abs(a - cups) - Math.abs(b - cups),
  );
  return best > 0 && isNear(best, cups, 0.06) ? best : null;
}
const usVolume = (ml: number): string => {
  if (ml >= 1400)
    return amountText(toStep(ml / 960, 0.25), "cup").replace(/cups?$/, "qt");
  if (ml >= 55) {
    const cups = inCups(ml);
    return cups === null
      ? amountText(toStep(ml / 30, 0.5), "fl_oz")
      : amountText(cups, "cup");
  }
  const spoons = Math.round(ml / 15);
  if (spoons > 0 && isNear(spoons * 15, ml, 0.06))
    return amountText(spoons, "tbsp");
  return ml < 30
    ? amountText(toStep(ml / 5, ml < 5 ? 0.25 : 0.5), "tsp")
    : amountText(toStep(ml / 15, 0.5), "tbsp");
};
const metric = (n: number): number => toStep(n, n < 20 ? 1 : n < 1000 ? 5 : 10);

/** One amount in the units of the household. An amount that has them already, a cup or a spoon is not touched. */
function converted(quantity: number, unit: Unit, to: RecipeUnits): string {
  const from = SYSTEM[unit];
  if (!from || from === to) return amountText(quantity, unit);
  const mass = MASS[unit];
  if (mass !== undefined) {
    if (to === "metric") return amountText(metric(quantity * mass), "g");
    const [n, word] = usWeight(quantity * mass);
    return amountText(n, word);
  }
  const ml = quantity * (VOLUME_ML[unit] ?? 0);
  return to === "metric" ? amountText(metric(ml), "ml") : usVolume(ml);
}

/* ---------- all amounts in a text ---------- */

const MEASURED = UNIT_WORDS.filter(
  ([unit]) => MASS[unit] !== undefined || VOLUME_ML[unit] !== undefined,
);
/** "Half a pound" too, but only with the long words: "à l'orange" holds no liter. */
const LONG =
  "grams?|kilos?|kilograms?|milliliters?|millilitres?|liters?|litres?|fluid ounces?|ounces?|pounds?";
const WRITTEN = new RegExp(
  `(?<![\\p{L}\\d.,]|\\d/)(?:(${NUMBER})(?:\\s*(?:-|–|to|or)\\s*(${NUMBER}))?(?:\\s*|-)(${MEASURED.map(([, words]) => words).join("|")})|(half an?|an?|one|two|three|four)\\s+(${LONG}))(?!\\p{L})`,
  "giu",
);

type Found = {
  start: number;
  end: number;
  quantity: number;
  high: number | null;
  unit: Unit;
};
const isWeight = ({ unit }: Found) => MASS[unit] !== undefined;
const sizeOf = ({ quantity, unit }: Found) =>
  quantity * (MASS[unit] ?? VOLUME_ML[unit] ?? 0);

/** The same amount twice: "1 lb (450 g)", "200 g / 7 oz". */
const AGAIN = /^\s*(\(|\/|=)\s*(?:about|approx\.?|ca\.?|~)?\s*$/i;
/** One amount in two units: "1 lb 4 oz". */
const AND = /^\s*(?:,|and|\+)?\s*$/i;

function amountsOf(text: string): Found[] {
  return [...text.matchAll(WRITTEN)].flatMap((match) => {
    const [whole, low, high, word, inWords, long] = match;
    const said = (word ?? long ?? "").toLowerCase();
    const unit = MEASURED.find(([, words]) =>
      new RegExp(`^(?:${words})$`, "i").test(said),
    )?.[0];
    if (!unit) return [];
    return [
      {
        start: match.index,
        end: match.index + whole.length,
        quantity: parseNumber(low ?? inWords ?? ""),
        high: high ? parseNumber(high) : null,
        unit,
      },
    ];
  });
}

/** "7 to 9 oz", "14 oz to 1.1 lb". */
function rangeText(from: string, to: string): string {
  const [number, unit] = splitAmount(from);
  return unit === splitAmount(to)[1]
    ? `${number} to ${to}`
    : `${from} to ${to}`;
}
const splitAmount = (amount: string): [string, string] => {
  const at = amount.indexOf(" ");
  return [amount.slice(0, at), amount.slice(at + 1).replace(/s$/, "")];
};

/**
 * A text with its weights and liquids in the units of the household: a line of the list, a step, a plate. It changes no amount, only its
 * words, so it does not have to know which food an amount belongs to. A list and a step that say the same go on saying the same.
 */
export function inUnits(text: string, units: ShownUnits): string {
  if (units === null) return text;
  const isForeign = (one: Found) =>
    SYSTEM[one.unit] !== undefined && SYSTEM[one.unit] !== units;
  const all = amountsOf(text);
  let out = "";
  let at = 0;
  for (let i = 0; i < all.length; i++) {
    const one = all[i];
    const next = all[i + 1];
    if (!one) break;
    const between = next ? text.slice(one.end, next.start) : "";
    if (next && isWeight(one) === isWeight(next)) {
      const again = AGAIN.exec(between);
      if (
        again &&
        isForeign(one) !== isForeign(next) &&
        isNear(sizeOf(one), sizeOf(next), 0.08)
      ) {
        const close =
          again[1] === "(" ? /^\s*\)/.exec(text.slice(next.end)) : null;
        const kept = isForeign(one) ? next : one;
        out += text.slice(at, one.start) + text.slice(kept.start, kept.end);
        at = next.end + (close?.[0].length ?? 0);
        i++;
        continue;
      }
      if (one.unit === "lb" && next.unit === "oz" && AND.test(between)) {
        if (isForeign(one)) {
          const g = sizeOf(one) + sizeOf(next);
          out += text.slice(at, one.start) + converted(g / 453.6, "lb", units);
          at = next.end;
        }
        i++;
        continue;
      }
    }
    if (!isForeign(one)) continue;
    const low = converted(one.quantity, one.unit, units);
    out +=
      text.slice(at, one.start) +
      (one.high === null
        ? low
        : rangeText(low, converted(one.high, one.unit, units)));
    at = one.end;
  }
  return out + text.slice(at);
}

/* ---------- weights on a scale ---------- */

/** One person's share. Never in pounds: "14.5 oz" and "17 oz" are easy to compare, "14.5 oz" and "1.1 lb" are not. */
export const plateText = (g: number, units: RecipeUnits): string =>
  units === "us"
    ? amountText(inOunces(g), "oz")
    : amountText(toStep(g, 5), "g");

/** "1050 g", "37 oz": whole numbers of one unit, so that a number typed without one means the same. */
export const weightText = (g: number, units: RecipeUnits): string =>
  units === "us"
    ? amountText(Math.max(1, Math.round(g / 28.35)), "oz")
    : amountText(Math.round(g), "g");

/** Grams. "37", "2 lb 5 oz" and "1050 g" are understood in both. null = not a weight. */
export function readWeight(text: string, units: RecipeUnits): number | null {
  const said = amountsOf(text).filter(isWeight);
  const g =
    said.length > 0
      ? said.reduce((sum, one) => sum + sizeOf(one), 0)
      : parseNumber(text) * (units === "us" ? 28.35 : 1);
  return Number.isFinite(g) && g > 0 ? Math.round(g) : null;
}
