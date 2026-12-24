import { expect, test } from "vitest";
import { exactFood, type SavedFood, similarFoods } from "./foods";

const food = (name: string, ...aliases: string[]): SavedFood => ({
  id: name,
  name,
  aisle: "other",
  foodGroup: "other",
  packG: null,
  pieceG: null,
  densityGPerMl: null,
  location: "fridge",
  aliases,
  barcode: null,
  source: "missing",
  per100g: null,
});
const FOODS = [
  food("Eggs"),
  food("Tomatoes"),
  food("Crushed tomatoes, canned"),
  food("Chicken breast", "filet z kurczaka"),
  food("Greek yogurt 2%"),
  food("Blueberries"),
  food("Rice"),
  food("Licorice"),
];
const names = (text: string) => similarFoods(text, FOODS).map((f) => f.name);

test("finds the food that is meant, in any case, number or learned name", () => {
  for (const [text, name] of [
    ["eggs", "Eggs"],
    [" Egg ", "Eggs"],
    ["tomato", "Tomatoes"],
    ["Filet z kurczaka", "Chicken breast"],
    ["blueberry", "Blueberries"],
  ] as const)
    expect(exactFood(text, FOODS)?.name).toBe(name);
});
test("does not take a similar food for the same", () => {
  expect(exactFood("yogurt", FOODS)).toBeNull();
  expect(exactFood("cream", FOODS)).toBeNull();
  expect(exactFood("!!", [food("米")])).toBeNull();
});
test("offers what shares a word, best first", () => {
  expect(names("canned tomatoes")).toEqual([
    "Crushed tomatoes, canned",
    "Tomatoes",
  ]);
  expect(names("chick")).toEqual(["Chicken breast"]);
  expect(names("rice")).toEqual(["Rice"]); // not licorice
  expect(names("kimchi")).toEqual([]);
});
