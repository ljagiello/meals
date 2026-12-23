import { expect, test } from "vitest";
import {
  type ListedRecipe,
  matching,
  recipeRows,
  type SoonMeal,
} from "./recipe-list";

const recipe = (
  id: string,
  takes: Record<string, number | null | "open">,
  more: Partial<ListedRecipe> = {},
): ListedRecipe => ({
  id,
  title: id,
  shortTitle: null,
  minutes: 30,
  servings: 3,
  ratings: [],
  lastCookedOn: null,
  parts: [
    {
      id: `${id}-part`,
      takes: Object.entries(takes).map(([productId, grams]) => ({
        productId,
        grams: grams === "open" ? null : grams,
        isOpen: grams === "open",
        usableFraction: 1,
        neverBuy: false,
        optional: false,
      })),
    },
  ],
  ...more,
});
const meal = (
  date: string,
  recipeId: string,
  factor = 1,
  slot: SoonMeal["slot"] = "dinner",
): SoonMeal => ({
  date,
  slot,
  recipeId,
  factors: new Map([[`${recipeId}-part`, factor]]),
});
const there = (productId: string, lowG: number, isStale = false) => ({
  productId,
  lowG,
  isStale,
});
const rows = (
  recipes: ListedRecipe[],
  soon: SoonMeal[] = [],
  stock: ReturnType<typeof there>[] = [],
) => recipeRows({ recipes, soon, stock, today: "2026-12-22", people: 3 });
const ids = (list: { id: string }[]) => list.map(({ id }) => id);
const atHome = (list: { id: string; allAtHome: boolean }[]) =>
  ids(list.filter(({ allAtHome }) => allAtHome));

test("planned soon first, in the order of the meals, then liked and not had lately", () => {
  const list = rows(
    [
      recipe("yesterday", {}, { lastCookedOn: "2026-12-21" }),
      recipe("loved", {}, { lastCookedOn: "2026-12-12", ratings: [2, 2] }),
      recipe("disliked", {}, { ratings: [-1, -1] }),
      recipe("never", {}),
      recipe("friday", {}),
      recipe("tonight", {}),
      recipe("lunch", {}),
    ],
    [
      meal("2026-12-25", "friday"),
      meal("2026-12-22", "tonight"),
      meal("2026-12-26", "tonight"),
      meal("2026-12-22", "lunch", 1, "lunch"),
      meal("2026-12-23", "archived"),
    ],
  );
  expect(ids(list)).toEqual([
    "lunch",
    "tonight",
    "friday",
    "loved",
    "never",
    "disliked",
    "yesterday",
  ]);
});

test("all at home needs every food, seen lately, in the amount for everybody", () => {
  const dish = (servings: number) =>
    recipe("dish", { rice: 300, salt: null }, { servings });
  expect(atHome(rows([dish(3)], [], [there("rice", 290)]))).toEqual(["dish"]);
  expect(atHome(rows([dish(3)], [], [there("rice", 280)]))).toEqual([]);
  expect(atHome(rows([dish(2)], [], [there("rice", 290)]))).toEqual([]);
  expect(atHome(rows([dish(3)], [], [there("rice", 900, true)]))).toEqual([]);
  expect(atHome(rows([dish(3)]))).toEqual([]);
  expect(atHome(rows([recipe("only salt", { salt: null })]))).toEqual([]);
});

test("food that an earlier meal takes is not at home for the next one", () => {
  const recipes = [
    recipe("tonight", { rice: 300 }),
    recipe("friday", { rice: 300 }),
    recipe("other", { rice: 300 }),
  ];
  const soon = [meal("2026-12-22", "tonight"), meal("2026-12-25", "friday")];
  expect(atHome(rows(recipes, soon, [there("rice", 500)]))).toEqual([
    "tonight",
  ]);
  expect(atHome(rows(recipes, soon, [there("rice", 600)]))).toEqual([
    "tonight",
    "friday",
  ]);
  expect(atHome(rows(recipes, soon, [there("rice", 900)]))).toHaveLength(3);
  const bigger = [meal("2026-12-22", "tonight", 2), ...soon.slice(1)];
  expect(atHome(rows(recipes, bigger, [there("rice", 500)]))).toEqual([]);
});

test("while nobody knows how much a dish takes, it is not all at home, nor is a later one with the same food", () => {
  const stock = [there("rice", 5000), there("chicken", 5000)];
  const recipes = [
    recipe("asks", { rice: 300, chicken: "open" }),
    recipe("salted", { rice: 300, salt: null }),
    recipe("chicken", { chicken: 300 }),
  ];
  expect(atHome(rows(recipes, [], stock)).toSorted()).toEqual([
    "chicken",
    "salted",
  ]);
  expect(atHome(rows(recipes, [meal("2026-12-22", "asks")], stock))).toEqual([
    "salted",
  ]);
});

test("typing finds a recipe by any word of either name", () => {
  const recipes = [
    { title: "Lemon chicken with rice", shortTitle: "Lemon chicken" },
    { title: "Beef tacos", shortTitle: "Tuesday tacos" },
  ];
  expect(matching(recipes, "rice LEM")).toEqual([recipes[0]]);
  expect(matching(recipes, " tues")).toEqual([recipes[1]]);
  expect(matching(recipes, "lemon tacos")).toEqual([]);
  expect(matching(recipes, "")).toEqual(recipes);
});
