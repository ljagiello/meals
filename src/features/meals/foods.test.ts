import { describe, expect, it } from "vitest";
import { type InStock, type MealUse, needsByMeal } from "@/domain/needs";
import { type ListedRecipe, recipeRows } from "@/features/recipes/recipe-list";
import { foodsOf, remarkOf } from "./foods";
import { planMeal } from "./planner";
import { DISHES, eaters, nextId, planning, stored } from "./test/sample";

const TODAY = "2026-12-22";
const recipeId = DISHES.threeParts.recipe.id;
const meal = stored(
  planMeal(
    planning(),
    { eaters, meals: [] },
    { newId: nextId(), date: TODAY, slot: "dinner", recipeId, meal: null },
  ),
);
const food = (name: string, grams: number) => ({
  productId: name,
  name,
  aisle: "produce",
  kcal: 100,
  grams,
  isOpen: false,
  isStaple: false,
  isOptional: false,
});
const use = (
  mealId: string,
  dish: string | null,
  name: string,
  grams: number,
): MealUse => ({
  ...food(name, grams),
  isSide: false,
  mealId,
  date: TODAY,
  slot: "dinner",
  dish: "Test",
  recipeId: dish,
});
const there = (name: string, grams: number): InStock => ({
  productId: name,
  estG: grams,
  lowG: grams,
  highG: grams,
  isLow: false,
  isStale: false,
});
const needs = (uses: MealUse[], stock: InStock[]) => ({
  uses,
  stock,
  ...needsByMeal(uses, stock),
});

describe("what a planned meal says about its foods", () => {
  const uses = [
    use(meal.plan.id, recipeId, "Beans", 600),
    use(meal.plan.id, recipeId, "Corn", 300),
  ];
  it("says how many foods have to be bought, or that all are at home", () => {
    expect(remarkOf(meal, needs(uses, [there("Beans", 900)]))).toBe("1 to buy");
    expect(
      remarkOf(meal, needs(uses, [there("Beans", 900), there("Corn", 900)])),
    ).toBe("all at home");
  });

  it("says nothing before it is known, for leftovers, and about the dish that was there a moment ago", () => {
    expect(remarkOf(meal, undefined)).toBeUndefined();
    expect(remarkOf(meal, needs([], []))).toBeUndefined();
    const before = uses.map((one) => ({ ...one, recipeId: "another" }));
    expect(remarkOf(meal, needs(before, []))).toBeUndefined();
  });
});

describe("what the dishes in the sheet say", () => {
  const recipe = (id: string, lines: [string, number][]): ListedRecipe => ({
    id,
    title: id,
    shortTitle: null,
    minutes: 30,
    servings: 3,
    ratings: [],
    lastCookedOn: null,
    lines: lines.map(([name, grams]) => ({
      ...food(name, grams),
      usableFraction: 1,
      neverBuy: false,
    })),
  });
  const recipes = [
    recipe(recipeId, [["Beans", 600]]),
    recipe("other", [
      ["Beans", 500],
      ["Rice", 100],
    ]),
  ];
  // Tonight takes the beans.
  const planned = [use(meal.plan.id, recipeId, "Beans", 600)];
  const stock = [there("Beans", 600)];
  const said = (insteadOf: string | null) =>
    foodsOf(
      recipeRows({
        recipes,
        planned,
        stock,
        today: TODAY,
        people: 3,
        insteadOf,
      }),
      needs(planned, stock),
      meal,
    );

  it("counts the food of the replaced meal as free, and asks for its own dish as planned", () => {
    const foods = said(meal.plan.id);
    expect(foods.get(recipeId)).toEqual({
      madeOf: "Beans",
      remark: "all at home",
    });
    expect(foods.get("other")).toEqual({
      madeOf: "Beans, rice",
      remark: "1 to buy",
    });
    expect(said(null).get("other")?.remark).toBe("2 to buy");
  });
});
