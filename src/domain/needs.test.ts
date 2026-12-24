import { expect, test } from "vitest";
import {
  canDoWithout,
  type InStock,
  isAllAtHome,
  type MealUse,
  madeOf,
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
});

test("a dish can do without herbs and sides, not without its beef or its cumin", () => {
  const spare = tacos.filter((one) => canDoWithout(one, tacos));
  expect(spare.map(({ name }) => name)).toEqual(["Cilantro", "Greek yogurt"]);
});

test("a line of the list is for the meals that miss the food, before and after it was bought", () => {
  const thursday = { mealId: "thursday", date: "2026-12-24", dish: "Bowls" };
  const uses = [
    use("Rice", 300, thursday),
    use("Rice", 300),
    use("Beans", 400),
  ];
  const dishes = (stock: InStock[], boughtG: number) =>
    whatFor("Rice", uses, stock, boughtG).map(({ dish }) => dish);
  expect(dishes([], 0)).toEqual(["Tacos", "Bowls"]);
  expect(dishes([there("Rice", 300)], 0)).toEqual(["Bowls"]);
  expect(dishes([there("Rice", 1200)], 900)).toEqual(["Bowls"]);
  expect(dishes([there("Rice", 900)], 900)).toEqual(["Tacos", "Bowls"]);
});
