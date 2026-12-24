import { expect, test } from "vitest";
import type { InStock, MealUse } from "@/domain/needs";
import {
  homeRemark,
  type Line,
  type ListedRecipe,
  matching,
  type RecipeRow,
  recipeRows,
} from "./recipe-list";

const food = (productId: string, grams: number | null | "open") => ({
  productId,
  name: productId,
  aisle: "other",
  kcal: 100,
  grams: grams === "open" ? null : grams,
  isOpen: grams === "open",
  isStaple: false,
  isOptional: false,
});
type Takes = Record<string, number | null | "open">;
const lines = (takes: Takes): Line[] =>
  Object.entries(takes).map(([id, grams]) => ({
    ...food(id, grams),
    usableFraction: 1,
    neverBuy: false,
  }));
const recipe = (
  id: string,
  takes: Takes,
  more: Partial<ListedRecipe> = {},
): ListedRecipe => ({
  id,
  title: id,
  shortTitle: null,
  minutes: 30,
  servings: 3,
  ratings: [],
  lastCookedOn: null,
  lines: lines(takes),
  ...more,
});
const meal = (
  date: string,
  recipeId: string,
  takes: Takes = { rice: 300 },
  slot: MealUse["slot"] = "dinner",
): MealUse[] =>
  Object.entries(takes).map(([id, grams]) => ({
    ...food(id, grams),
    isSide: false,
    mealId: `${date} ${slot}`,
    date,
    slot,
    dish: recipeId,
    recipeId,
  }));
const there = (productId: string, grams: number, isStale = false): InStock => ({
  productId,
  estG: grams,
  lowG: grams,
  highG: grams,
  isLow: false,
  isStale,
});
const rows = (
  recipes: ListedRecipe[],
  planned: MealUse[][] = [],
  stock: InStock[] = [],
  insteadOf: string | null = null,
) =>
  recipeRows({
    recipes,
    planned: planned.flat(),
    stock,
    today: "2026-12-22",
    people: 3,
    insteadOf,
  });
const ids = (list: { id: string }[]) => list.map(({ id }) => id);
const remarks = (list: RecipeRow[]) =>
  Object.fromEntries(list.map(({ id, needs }) => [id, homeRemark(needs)]));
const atHome = (list: RecipeRow[]) =>
  ids(list.filter(({ needs }) => homeRemark(needs) === "all at home"));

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
      meal("2026-12-22", "lunch", { rice: 300 }, "lunch"),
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
  const bigger = [
    meal("2026-12-22", "tonight", { rice: 600 }),
    ...soon.slice(1),
  ];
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
  const asked = meal("2026-12-22", "asks", { rice: 300, chicken: "open" });
  expect(atHome(rows(recipes, [asked], stock))).toEqual(["salted"]);
});

test("says how many foods to buy, and a dish that takes the place of another one gets its food", () => {
  const recipes = [
    recipe("tonight", { rice: 300, beef: 500 }),
    recipe("fried rice", { rice: 300, eggs: 200 }),
  ];
  const planned = [meal("2026-12-22", "tonight", { rice: 300, beef: 500 })];
  const stock = [there("rice", 300), there("eggs", 600)];
  expect(remarks(rows(recipes, planned, stock))).toEqual({
    tonight: "1 to buy",
    "fried rice": "1 to buy",
  });
  expect(
    remarks(rows(recipes, planned, stock, "2026-12-22 dinner")),
  ).toMatchObject({ "fried rice": "all at home" });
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
