// What a dish takes, and whether that is at home: for "To buy" on a dish, for the list of recipes and for what a line of the
// shopping list is for. The one place that decides it in the app; private.home_check() decides the same for a whole list. Pure.
import { SLOTS, type Slot } from "./drafts.ts";

/** One food of one dish. */
export type Use = {
  productId: string;
  name: string;
  aisle: string;
  /** In 100 g. null = not known. */
  kcal: number | null;
  /** As bought, with peel and core. null = "to taste", unless isOpen. */
  grams: number | null;
  /** Nobody has said how much yet. */
  isOpen: boolean;
  isStaple: boolean;
  isOptional: boolean;
  /** Yogurt or bread beside somebody's plate. */
  isSide: boolean;
};
export type MealUse = Use & {
  mealId: string;
  date: string;
  slot: Slot;
  dish: string;
  recipeId: string | null;
};
/** One row of the view stock_amounts. */
export type InStock = {
  productId: string;
  /** null = it is there, nobody knows how much. */
  estG: number | null;
  lowG: number;
  highG: number | null;
  isLow: boolean;
  isStale: boolean;
};

/** maybe = it was there, but nobody can say whether it is enough; or a pinch of something that was never written down. */
export type FoodState = "home" | "maybe" | "buy";
export type Need = Use & { state: FoodState };

/** Grams that other meals take out of the same kitchen. Infinity = one of them takes some, and nobody knows how much. */
export type Taken = Map<string, number>;

function stateOf(use: Use, rows: InStock[], before: number): FoodState {
  const isUnsure = use.isOpen || before === Number.POSITIVE_INFINITY;
  const taken = Number.isFinite(before) ? before : 0;
  const grams = use.grams ?? 0;
  if (rows.length === 0)
    return use.isStaple || (grams === 0 && !use.isOpen) ? "maybe" : "buy";
  const there = rows.filter(({ estG }) => estG === null || estG > 0);
  if (there.length === 0) return "buy";
  const low = rows.reduce((sum, r) => sum + (r.isStale ? 0 : r.lowG), 0);
  const isOpenEnded = rows.some(({ highG }) => highG === null);
  const high = rows.reduce((sum, { highG }) => sum + (highG ?? 0), 0);
  // 5% less will do, of everything together: the list counts the same way.
  const wanted = 0.95 * (taken + grams);
  if (grams > 0 && !isOpenEnded && high < wanted) return "buy";
  if (use.isStaple && there.every(({ isLow }) => isLow)) return "buy";
  if (isUnsure || (grams > 0 && low < wanted)) return "maybe";
  return there.every(({ isStale }) => isStale) ? "maybe" : "home";
}

const byProduct = (stock: InStock[]) =>
  Map.groupBy(stock, ({ productId }) => productId);

/** The foods of one dish, each with where it is. `taken` = what the meals before it take. */
export function needsOf(uses: Use[], stock: InStock[], taken: Taken): Need[] {
  const rows = byProduct(stock);
  return uses.map((use) => ({
    ...use,
    state: stateOf(
      use,
      rows.get(use.productId) ?? [],
      taken.get(use.productId) ?? 0,
    ),
  }));
}

const inOrder = (a: MealUse, b: MealUse) =>
  a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot);

/** Every planned meal with its foods. The first meal takes first, so a later one may miss what is at home now. */
export function needsByMeal(
  uses: MealUse[],
  stock: InStock[],
): { byMeal: Map<string, Need[]>; taken: Taken } {
  const byMeal = new Map<string, Need[]>();
  const taken: Taken = new Map();
  const meals = Map.groupBy(uses.toSorted(inOrder), ({ mealId }) => mealId);
  for (const [mealId, own] of meals) {
    byMeal.set(mealId, needsOf(own, stock, taken));
    take(taken, own);
  }
  return { byMeal, taken };
}
function take(taken: Taken, uses: Use[]) {
  for (const { productId, grams, isOpen } of uses)
    taken.set(
      productId,
      (taken.get(productId) ?? 0) +
        (isOpen ? Number.POSITIVE_INFINITY : (grams ?? 0)),
    );
}

/**
 * A dish that is not planned yet: what has to be bought if it is cooked besides everything that is planned. `insteadOf` = the meal
 * it would replace, whose food is free again.
 */
export function needsOfDish(
  dish: Use[],
  planned: MealUse[],
  stock: InStock[],
  insteadOf: string | null = null,
): Need[] {
  const taken: Taken = new Map();
  take(
    taken,
    planned.filter(({ mealId }) => mealId !== insteadOf),
  );
  return needsOf(dish, stock, taken);
}

/** How many foods have to be bought. What is only maybe there does not count, and nobody has to buy what is optional. */
export const toBuy = (needs: Need[]): number =>
  needs.filter(({ state, isOptional }) => state === "buy" && !isOptional)
    .length;

/** Nothing to buy and nothing to look for. Salt that nobody wrote down is no reason to doubt. */
export function isAllAtHome(needs: Need[]): boolean {
  const wanted = needs.filter(
    ({ grams, isOpen, isOptional }) =>
      !isOptional && (grams !== null || isOpen),
  );
  return wanted.length > 0 && wanted.every(({ state }) => state === "home");
}

/* ---------- what a dish is made of ---------- */

/** How much of the dish it is, 0 to 1: by weight and by calories, because a salad is light and butter is small. */
function shares(uses: Use[]): Map<string, number> {
  const main = uses.filter(({ isSide }) => !isSide);
  const kcal = (use: Use) => ((use.grams ?? 0) * (use.kcal ?? 0)) / 100;
  const allG = main.reduce((sum, { grams }) => sum + (grams ?? 0), 0) || 1;
  const allKcal = main.reduce((sum, use) => sum + kcal(use), 0) || 1;
  return new Map(
    main.map((use) => [
      use.productId,
      ((use.grams ?? 0) / allG + kcal(use) / allKcal) / 2,
    ]),
  );
}

const isMeat = ({ aisle }: Use) => aisle === "meat_fish";
/** "Ground beef, corn tortillas, cabbage": what somebody who does not know the dish wants to hear first. */
export function madeOf(uses: Use[], count = 3): string {
  const share = shares(uses);
  const names = uses
    .filter((use) => !use.isSide && use.aisle !== "spices_sauces")
    .toSorted(
      (a, b) => (share.get(b.productId) ?? 0) - (share.get(a.productId) ?? 0),
    )
    .slice(0, count)
    // Nobody calls it a dish of potatoes with salmon.
    .toSorted((a, b) => Number(isMeat(b)) - Number(isMeat(a)))
    .map(({ name }) => name.replace(/^canned /i, ""));
  const text = names.join(", ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Herbs and the like: the dish can be cooked without them. Anything else is needed, baking powder too. */
export const canDoWithout = (use: Use, dish: Use[]): boolean =>
  use.isOptional ||
  use.isSide ||
  (use.aisle === "produce" &&
    !use.isOpen &&
    (shares(dish).get(use.productId) ?? 0) < 0.02);

/* ---------- what a line of the shopping list is for ---------- */

export type WhatFor = MealUse & { canDoWithout: boolean };
/** The meals that miss this food with what is at home now, in order. What was bought since is at home, so a tick changes the answer. */
export function whatFor(
  productId: string,
  uses: MealUse[],
  stock: InStock[],
): WhatFor[] {
  const { byMeal } = needsByMeal(
    uses.filter((use) => use.productId === productId),
    stock.filter((row) => row.productId === productId),
  );
  const dishes = Map.groupBy(uses, ({ mealId }) => mealId);
  return uses
    .filter(
      (use) =>
        use.productId === productId &&
        byMeal.get(use.mealId)?.[0]?.state !== "home",
    )
    .toSorted(inOrder)
    .map((use) => ({
      ...use,
      canDoWithout: canDoWithout(use, dishes.get(use.mealId) ?? []),
    }));
}

/** What a line of the list says about itself. */
export type ListItem = {
  /** null = typed by somebody, and not a food of this household. */
  productId: string | null;
  source: "plan" | "staple" | "manual";
  /** check = maybe at home. */
  state: "buy" | "check";
  /** What this list has brought already. */
  boughtG: number;
  checkedAt: string | null;
};
/**
 * The meals on the days of the list that miss an item if nobody buys it: the same before and after the tick, so no row changes under the
 * finger. The meals before them take first, on other days too.
 */
export const mealsFor = (
  item: ListItem,
  dates: string[],
  uses: MealUse[],
  stock: InStock[],
): WhatFor[] =>
  item.productId === null
    ? []
    : whatFor(
        item.productId,
        uses,
        // Nobody ticks what is maybe at home. There the doubt itself counts.
        item.state === "check" ? stock : beforeTheList(item, stock),
      ).filter(({ date }) => dates.includes(date));

/**
 * What was at home without what this list has brought, as one plain amount. A tick makes an old amount fresh, a guess a count and a nearly
 * empty pack a full one, so the rows cannot be compared; what it never changes is the sum of the best guesses less what was bought.
 */
function beforeTheList(
  { productId, source, boughtG, checkedAt }: ListItem,
  stock: InStock[],
): InStock[] {
  // Bought, and nobody knows how much. The plan asks to buy such a food only when none is there.
  if (checkedAt !== null && boughtG === 0 && source !== "manual") return [];
  const own = stock.filter((row) => row.productId === productId);
  const grams =
    own.reduce((sum, { estG, lowG }) => sum + (estG ?? lowG), 0) - boughtG;
  const [first] = own;
  return first && grams > 0
    ? [
        {
          productId: first.productId,
          estG: grams,
          lowG: grams,
          highG: grams,
          isLow: false,
          isStale: false,
        },
      ]
    : [];
}
