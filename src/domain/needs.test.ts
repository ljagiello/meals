import { describe, expect, test } from "vitest";
import {
  canDoWithout,
  type InStock,
  isAllAtHome,
  type ListItem,
  type MealUse,
  madeOf,
  mealsFor,
  needsByMeal,
  needsOf,
  toBuy,
  whatFor,
} from "./needs";

const use = (
  name: string,
  grams: number | null,
  more: Partial<MealUse> = {},
): MealUse => ({
  productId: name,
  name,
  aisle: "dry_goods",
  kcal: 100,
  grams,
  isOpen: false,
  isStaple: false,
  isOptional: false,
  isSide: false,
  mealId: "tonight",
  date: "2026-12-22",
  slot: "dinner",
  dish: "Tacos",
  recipeId: null,
  ...more,
});
const there = (
  productId: string,
  estG: number | null,
  more: Partial<InStock> = {},
): InStock => ({
  productId,
  estG,
  lowG: estG ?? 0,
  highG: estG,
  isLow: false,
  isStale: false,
  ...more,
});
const state = (one: MealUse, stock: InStock[], before = 0) =>
  needsOf([one], stock, new Map([[one.productId, before]]))[0]?.state;

test("a food is at home if there is enough of it after the meals before", () => {
  expect(state(use("Rice", 300), [there("Rice", 290)])).toBe("home");
  expect(state(use("Rice", 300), [there("Rice", 200)])).toBe("buy");
  expect(state(use("Rice", 300), [there("Rice", 500)], 300)).toBe("buy");
  expect(state(use("Rice", 300), [])).toBe("buy");
  expect(state(use("Rice", 300), [there("Rice", 0)])).toBe("buy");
  expect(state(use("Rice", 300), [there("Rice", 575)], 300)).toBe("home");
  const twoPlaces = [there("Rice", 200), there("Rice", 100)];
  expect(state(use("Rice", 300), twoPlaces)).toBe("home");
});

test("maybe: seen long ago, a guess, or nobody knows how much", () => {
  const rice = use("Rice", 300);
  expect(state(rice, [there("Rice", 900, { isStale: true })])).toBe("maybe");
  expect(state(rice, [there("Rice", 320, { lowG: 224, highG: 416 })])).toBe(
    "maybe",
  );
  expect(state(rice, [there("Rice", null)])).toBe("maybe");
  const open = use("Rice", null, { isOpen: true });
  expect(state(open, [there("Rice", 900)])).toBe("maybe");
  expect(state(open, [])).toBe("buy");
  expect(state(rice, [there("Rice", 900)], Number.POSITIVE_INFINITY)).toBe(
    "maybe",
  );
});

test("a pinch of salt and what is always there are nothing to buy, until they are nearly used up", () => {
  expect(state(use("Salt", null), [])).toBe("maybe");
  const oil = use("Olive oil", 20, { isStaple: true });
  expect(state(oil, [])).toBe("maybe");
  expect(state(oil, [there("Olive oil", 60, { isLow: true })])).toBe("buy");
  const needs = needsOf(
    [use("Rice", 300), use("Salt", null)],
    [there("Rice", 300)],
    new Map(),
  );
  expect([toBuy(needs), isAllAtHome(needs)]).toEqual([0, true]);
  const herb = use("Cilantro", 10, { isOptional: true });
  const without = needsOf(
    [use("Rice", 300), herb],
    [there("Rice", 300)],
    new Map(),
  );
  expect([toBuy(without), isAllAtHome(without)]).toEqual([0, true]);
});

test("the first meal takes first", () => {
  const thursday = { mealId: "thursday", date: "2026-12-24" };
  const lunch = { mealId: "lunch", slot: "lunch" } as const;
  const { byMeal } = needsByMeal(
    [use("Rice", 300, thursday), use("Rice", 300), use("Rice", 200, lunch)],
    [there("Rice", 500)],
  );
  expect([...byMeal].map(([id, [need]]) => [id, need?.state])).toEqual([
    ["lunch", "home"],
    ["tonight", "home"],
    ["thursday", "buy"],
  ]);
});

const tacos = [
  use("Ground beef", 600, { kcal: 250, aisle: "meat_fish" }),
  use("Corn tortillas", 300, { kcal: 220, aisle: "bakery" }),
  use("Canned black beans", 425, { kcal: 90, aisle: "canned" }),
  use("Cilantro", 15, { kcal: 23, aisle: "produce" }),
  use("Cumin", 5, { kcal: 375, aisle: "spices_sauces" }),
  use("Greek yogurt", 900, { kcal: 60, aisle: "dairy_eggs", isSide: true }),
];

test("says what a dish is made of: the big things, no spices, nothing from the side", () => {
  expect(madeOf(tacos)).toBe("Ground beef, corn tortillas, black beans");
  expect(madeOf(tacos, 1)).toBe("Ground beef");
  expect(madeOf([])).toBe("");
  const salmon = [
    use("Potatoes", 1000, { kcal: 77, aisle: "produce" }),
    use("Salmon fillet", 600, { kcal: 180, aisle: "meat_fish" }),
  ];
  expect(madeOf(salmon)).toBe("Salmon fillet, potatoes");
});

test("a dish can do without herbs and sides, not without its beef or its cumin", () => {
  const spare = tacos.filter((one) => canDoWithout(one, tacos));
  expect(spare.map(({ name }) => name)).toEqual(["Cilantro", "Greek yogurt"]);
});

const bowls = { mealId: "thursday", date: "2026-12-24", dish: "Bowls" };

test("the meals that miss a food with what is at home", () => {
  const uses = [use("Rice", 300, bowls), use("Rice", 300), use("Beans", 400)];
  const dishes = (stock: InStock[]) =>
    whatFor("Rice", uses, stock).map(({ dish }) => dish);
  expect(dishes([])).toEqual(["Tacos", "Bowls"]);
  expect(dishes([there("Rice", 300)])).toEqual(["Bowls"]);
  expect(dishes([there("Rice", 600)])).toEqual([]);
  // One pack that nobody counted: half of it is sure.
  const guess = there("Rice", 700, { lowG: 350, highG: null });
  expect(dishes([guess])).toEqual(["Bowls"]);
});

describe("an item of the list is for the same meals before and after the tick", () => {
  const DAYS = ["2026-12-22", "2026-12-24"];
  const open: ListItem = {
    productId: "Rice",
    source: "plan",
    state: "buy",
    boughtG: 0,
    checkedAt: null,
  };
  const bought = (boughtG: number) => ({ boughtG, checkedAt: "2026-12-22" });
  const twice = [use("Rice", 300, bowls), use("Rice", 300)];
  const pinch = [use("Rice", null)];
  const low = { isLow: true };
  const guess = (g: number) => there("Rice", g, { lowG: g / 2, highG: null });
  type Case = [
    name: string,
    uses: MealUse[],
    before: InStock[],
    grams: number,
    after: InStock[],
    dishes: string[],
    more?: Partial<ListItem>,
  ];
  const cases: Case[] = [
    ["none there", twice, [], 900, [there("Rice", 900)], ["Tacos", "Bowls"]],
    [
      "a guess that is counted by the tick",
      twice,
      [there("Rice", 300, { lowG: 210, highG: 390 })],
      500,
      [there("Rice", 800)],
      ["Bowls"],
    ],
    [
      "not seen for months, then in the hand",
      twice,
      [there("Rice", 300, { isStale: true })],
      500,
      [there("Rice", 800)],
      ["Bowls"],
    ],
    [
      "always kept, nearly empty, and enough for the dishes",
      [use("Rice", 20, { isStaple: true })],
      [there("Rice", 50, low)],
      500,
      [there("Rice", 550)],
      [],
    ],
    [
      "a pinch of something whose pack size nobody knows",
      pinch,
      [],
      0,
      [there("Rice", null, { lowG: 250, highG: null })],
      ["Tacos"],
    ],
    [
      "a pinch, and the tick is one pack",
      pinch,
      [],
      0,
      [guess(500)],
      ["Tacos"],
    ],
    [
      "on top of a pack that nobody counted",
      [use("Rice", 800, bowls), use("Rice", 300)],
      [guess(500)],
      500,
      [there("Rice", 1000, { lowG: 750, highG: null })],
      ["Bowls"],
    ],
    [
      "in two places",
      twice,
      [there("Rice", 200), there("Rice", 100)],
      500,
      [there("Rice", 700), there("Rice", 100)],
      ["Bowls"],
    ],
    [
      "typed by somebody, and all of it is at home",
      [use("Rice", 300)],
      [there("Rice", 400)],
      0,
      [there("Rice", 900)],
      [],
      { source: "manual" },
    ],
  ];
  test.each(cases)("%s", (_, uses, before, grams, after, dishes, more) => {
    const item = { ...open, ...more };
    const named = (state: ListItem, stock: InStock[]) =>
      mealsFor(state, DAYS, uses, stock).map(({ dish }) => dish);
    expect(named(item, before)).toEqual(dishes);
    expect(named({ ...item, ...bought(grams) }, after)).toEqual(dishes);
  });

  test("only for the days of the list, though the meals before them take first", () => {
    const days = (dates: string[]) =>
      mealsFor(open, dates, twice, [there("Rice", 300)]).map(
        ({ dish }) => dish,
      );
    expect(days(["2026-12-24"])).toEqual(["Bowls"]);
    expect(days(["2026-12-22"])).toEqual([]);
  });

  test("maybe at home: the doubt counts", () => {
    const maybe = mealsFor(
      { ...open, state: "check" },
      DAYS,
      [use("Rice", 300)],
      [guess(500)],
    );
    expect(maybe.map(({ dish }) => dish)).toEqual(["Tacos"]);
    expect(mealsFor({ ...open, productId: null }, DAYS, twice, [])).toEqual([]);
  });
});
