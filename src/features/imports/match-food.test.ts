// @vitest-environment node
import { expect, test } from "vitest";
import {
  everydayFood,
  type FoodIndex,
  findKnown,
  findSimilar,
  nameKey,
  type SavedFood,
} from "./match-food";

const food = (name: string, over: Partial<SavedFood> = {}): SavedFood => ({
  id: name,
  name,
  brand: null,
  barcode: null,
  measures: [],
  densityGPerMl: null,
  proteinPer100g: null,
  isStaple: false,
  location: "cupboard",
  ...over,
});
const index = (
  foods: SavedFood[],
  aliases: [string, string][] = [],
): FoodIndex => ({ foods, aliases: new Map(aliases), usedBarcodes: new Set() });
const names = (name: string, ...saved: string[]) =>
  findSimilar({ name }, index(saved.map((n) => food(n)))).map((f) => f.name);

test("the same food under a slightly different name", () => {
  for (const [a, b] of [
    ["Chicken breasts, boneless", "chicken breast"],
    ["Fresh tomatoes", "tomato"],
    ["Blueberries", "blueberry"],
    ["Śmietana", "smietana"],
    ["Lemon, large", "lemon"],
  ] as const)
    expect(nameKey(a)).toBe(nameKey(b));
  for (const [a, b] of [
    ["ground beef", "beef"],
    ["whole milk", "milk"],
    ["cream cheese", "cream"],
    ["garlic bread", "garlic"],
  ] as const)
    expect(nameKey(a)).not.toBe(nameKey(b));
});

test("known: barcode first, then a learned name, then brand and name", () => {
  const own = index(
    [
      food("Greek yogurt", { brand: "365", barcode: "099482476472" }),
      food("Skyr", { barcode: null }),
      food("Rice"),
    ],
    [["filet z kurczaka", "Rice"]],
  );
  const find = (w: Parameters<typeof findKnown>[0]) => {
    const hit = findKnown(w, own);
    return hit && [hit.food.name, hit.how];
  };
  // UPC-A and EAN-13 of the same pack
  expect(find({ name: "x", brand: null, barcode: "0099482476472" })).toEqual([
    "Greek yogurt",
    "barcode",
  ]);
  expect(find({ name: "Filet z kurczaka " })).toEqual(["Rice", "alias"]);
  expect(find({ name: "greek yogurts", brand: "365" })).toEqual([
    "Greek yogurt",
    "name",
  ]);
  expect(find({ name: "greek yogurt", brand: "Chobani" })).toBeNull();
  // A recipe names no brand and takes what is there.
  expect(find({ name: "greek yogurt" })).toEqual(["Greek yogurt", "name"]);
  expect(find({ name: "" })).toBeNull();
});

test("two foods with one name are never chosen by chance", () => {
  const two = index([
    food("Yogurt", { id: "a", brand: "365" }),
    food("Yogurt", { id: "b", brand: "Chobani" }),
  ]);
  expect(findKnown({ name: "yogurt" }, two)).toBeNull();
  expect(findSimilar({ name: "yogurt" }, two).map((f) => f.id)).toEqual([
    "a",
    "b",
  ]);
});

test("similar foods are offered, other foods with a common word are not", () => {
  expect(names("rice", "Jasmine rice", "Rice vinegar", "Oats")).toEqual([
    "Jasmine rice",
  ]);
  expect(names("cheddar", "Cheddar cheese", "Garlic bread")).toEqual([
    "Cheddar cheese",
  ]);
  expect(names("garlic", "Garlic bread")).toEqual([]);
  expect(names("chicken broth", "Chicken breast")).toEqual([]);
  expect(names("extra virgin olive oil", "Olive oil", "Sesame oil")).toEqual([
    "Olive oil",
  ]);
});

test("everyday foods are known under their other names", () => {
  expect(everydayFood("yellow onion")).toBe("onions");
  expect(everydayFood("Boneless skinless chicken breasts")).toBe(
    "chickenBreast",
  );
  expect(everydayFood("Kosher salt")).toBe("salt");
  expect(everydayFood("dragon fruit dip")).toBeNull();
  // A word that several foods share finds none of them, and another kind of milk is not milk.
  for (const name of ["cream", "chicken", "oat milk", "beans", "fresh thyme"])
    expect(everydayFood(name), name).toBeNull();
  for (const [name, food] of [
    ["thyme", "thyme"],
    ["chicken thighs", "chickenThighs"],
    ["canned black beans", "blackBeans"],
    ["milk", "milk"],
    ["fresh basil", "basil"],
  ] as const)
    expect(everydayFood(name), name).toBe(food);
  const own = index([food("Onions"), food("Red onion")]);
  expect(findKnown({ name: "yellow onion" }, own)?.food.name).toBe("Onions");
  expect(findKnown({ name: "red onions" }, own)?.food.name).toBe("Red onion");
});
