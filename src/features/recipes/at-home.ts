// "All at home": the one place that decides it, for the list of recipes and for the choice of a dish. Pure.

/** What a recipe takes, for its own number of servings. */
export type Takes = {
  productId: string;
  /** null = "to taste", unless isOpen. Nobody goes shopping for that, so it does not count. */
  grams: number | null;
  /** Nobody has said how much yet. */
  isOpen: boolean;
  usableFraction: number;
  neverBuy: boolean;
  optional: boolean;
}[];
/** Rows of the view stock_amounts. */
export type Stock = {
  productId: string;
  lowG: number;
  isStale: boolean;
}[];
/** Grams to buy per product. Infinity = nobody knows how much: no amount at home is surely enough, and nothing is surely left for the next meal. */
export type Amounts = Map<string, number>;

export function amountsOf(takes: Takes, factor: number): Amounts {
  const sum: Amounts = new Map();
  for (const line of takes) {
    if (line.neverBuy || line.optional) continue;
    const grams = line.isOpen ? Number.POSITIVE_INFINITY : line.grams;
    if (grams === null) continue;
    sum.set(
      line.productId,
      (sum.get(line.productId) ?? 0) + (grams * factor) / line.usableFraction,
    );
  }
  return sum;
}

/** Food that is surely there: seen lately, and even the low guess counts. The same rule as home_check() in the database. */
export function surelyThere(stock: Stock): Amounts {
  const sum: Amounts = new Map();
  for (const { productId, lowG, isStale } of stock)
    if (!isStale) sum.set(productId, (sum.get(productId) ?? 0) + lowG);
  return sum;
}

/** `before` = what the meals planned before this one take out of the same kitchen. */
export function isAllAtHome(
  needed: Amounts,
  there: Amounts,
  before: Amounts,
): boolean {
  if (needed.size === 0) return false;
  return [...needed].every(([id, grams]) => {
    const left = Math.max(0, (there.get(id) ?? 0) - (before.get(id) ?? 0));
    return left > 0 && left >= 0.95 * grams;
  });
}

export function addTo(sum: Amounts, more: Amounts): Amounts {
  const next = new Map(sum);
  for (const [id, grams] of more) next.set(id, (next.get(id) ?? 0) + grams);
  return next;
}
