import { describe, expect, test } from "vitest";
import {
  type Day,
  type Known,
  type PlannedPlates,
  plateOf,
  withMeal,
} from "./plates";

const ADULT = "adult";
const TEEN = "teen";
const part = (over: Partial<PlannedPlates["components"][number]> = {}) => ({
  position: 0,
  recipeComponentId: "stew",
  batchFactor: 1,
  cookedG: 1000,
  kcal: 100,
  proteinG: 10,
  carbsG: 8,
  fatG: 3,
  fiberG: 2,
  missingCount: 0,
  ...over,
});
/** 500 g of stew for the adult, 800 g for the teen. */
const dinner = (over: Partial<PlannedPlates> = {}): PlannedPlates => ({
  slot: "dinner",
  components: [part()],
  portions: [
    { position: 0, eaterId: ADULT, grams: 500 },
    { position: 0, eaterId: TEEN, grams: 800 },
  ],
  sides: [],
  ...over,
});
const yogurt = {
  eaterId: ADULT,
  name: "Yogurt",
  grams: 200,
  per100g: { kcal: 60, proteinG: 9, carbsG: 4, fatG: 2, fiberG: 1 },
  hasNumbers: true,
};
const nothingEaten = (...meals: PlannedPlates[]): Day => ({
  meals,
  known: [],
  missing: [],
});
const row = (over: Partial<Known> = {}): Known => ({
  eaterId: ADULT,
  slot: "dinner",
  state: "planned",
  kcal: null,
  proteinG: null,
  carbsG: null,
  fatG: null,
  missingCount: 0,
  ...over,
});

describe("one plate", () => {
  test("adds up the dish and the sides, carbs with their fiber", () => {
    const meal = dinner({ sides: [yogurt] });
    expect(plateOf(ADULT, meal, nothingEaten(meal), new Map())).toEqual({
      kcal: 620, // 500 + 120
      proteinG: 68, // 50 + 18
      carbsG: 60, // 50 + 10
      fatG: 19, // 15 + 4
      atLeast: false,
      sides: ["Yogurt"],
    });
    expect(plateOf(TEEN, meal, nothingEaten(meal), new Map())).toEqual({
      kcal: 800,
      proteinG: 80,
      carbsG: 80,
      fatG: 24,
      atLeast: false,
      sides: [],
    });
  });

  test("nobody who gets nothing has one", () => {
    const meal = dinner();
    expect(plateOf("other", meal, nothingEaten(meal), new Map())).toBeNull();
  });

  test("a side that changes no number is not named", () => {
    const tea = {
      ...yogurt,
      name: "Tea",
      per100g: { kcal: 0.2, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null },
    };
    const meal = dinner({ sides: [tea] });
    expect(plateOf(ADULT, meal, nothingEaten(meal), new Map())?.sides).toEqual(
      [],
    );
  });
});

describe("what the database knows", () => {
  const plate = (known: Known) => {
    const meal = dinner();
    return plateOf(
      ADULT,
      meal,
      { ...nothingEaten(meal), known: [known] },
      new Map(),
    );
  };

  test("a meal that is still to come has a row without numbers: the plan counts", () => {
    expect(plate(row())?.kcal).toBe(500);
    expect(plate(row({ state: "none" }))?.kcal).toBe(500);
  });

  test("what somebody ate of it wins over the plan", () => {
    const ate = { kcal: 350, proteinG: 35, carbsG: null, fatG: 10 };
    expect(plate(row({ state: "changed", ...ate }))).toMatchObject(ate);
  });

  test("whoever was out, ate nothing or had something else has no plate of it", () => {
    for (const state of ["away", "elsewhere", "skipped", "unknown"])
      expect(plate(row({ state, kcal: 700, proteinG: 30 })), state).toBeNull();
  });

  test("a meal in the place of another takes nothing over from it", () => {
    const before = dinner({ components: [part({ missingCount: 1 })] });
    const lunch = dinner({ slot: "lunch" });
    const instead = dinner({ components: [part({ kcal: 200 })] });
    const day = withMeal(
      {
        meals: [before, lunch],
        known: [
          row({ state: "as_planned", kcal: 500, proteinG: 50 }),
          row({ slot: "lunch" }),
        ],
        missing: [{ eaterId: ADULT, slot: "dinner", grams: 40 }],
      },
      instead,
    );
    expect(day.meals).toEqual([lunch, instead]);
    expect(plateOf(ADULT, instead, day, new Map())).toMatchObject({
      kcal: 1000,
      atLeast: false,
    });
  });
});

describe("food without nutrition", () => {
  // The whole pot is one and a half times the recipe and weighs 1,000 g: 500 g hold half of it.
  const meal = dinner({
    components: [part({ batchFactor: 1.5, missingCount: 1 })],
  });
  const plate = (day: Day, inRecipe: (number | null)[]) =>
    plateOf(ADULT, meal, day, new Map([["stew", inRecipe]]));

  test("matters from 15 g on the plate", () => {
    expect(plate(nothingEaten(meal), [20])?.atLeast).toBe(true); // 20 x 1.5 / 2 = 15
    expect(plate(nothingEaten(meal), [19.9])?.atLeast).toBe(false);
    expect(plate(nothingEaten(meal), [null])?.atLeast).toBe(false); // "to taste"
  });

  test("matters if nobody can tell how much it is: the recipe has changed since", () => {
    expect(plate(nothingEaten(meal), [])?.atLeast).toBe(true);
  });

  test("is added up over the day, and a meal that has none stays exact", () => {
    const lunch = { ...meal, slot: "lunch" as const };
    expect(plate(nothingEaten(meal, lunch), [10])?.atLeast).toBe(true); // 7.5 + 7.5
    const clean = dinner({ slot: "lunch" });
    const day = nothingEaten(meal, clean);
    const foods = new Map([["stew", [40]]]);
    expect(plateOf(ADULT, clean, day, foods)?.atLeast).toBe(false);
  });

  test("counts what is over as the database says it, once", () => {
    const lunch = { ...meal, slot: "lunch" as const };
    const day = (grams: number | null): Day => ({
      meals: [lunch, meal],
      known: [
        row({ slot: "lunch", state: "assumed", kcal: 500, proteinG: 50 }),
        row(),
      ],
      missing: [
        { eaterId: ADULT, slot: "lunch", grams },
        { eaterId: TEEN, slot: "lunch", grams: 100 },
      ],
    });
    expect(plate(day(7.4), [10])?.atLeast).toBe(false); // 7.4 + 7.5
    expect(plate(day(7.5), [10])?.atLeast).toBe(true);
    expect(plate(day(null), [10])?.atLeast).toBe(true);
  });

  test("a side without numbers counts with its weight", () => {
    const side = { ...yogurt, hasNumbers: false };
    const with15 = dinner({ sides: [{ ...side, grams: 15 }] });
    const with14 = dinner({ sides: [{ ...side, grams: 14 }] });
    const isAtLeast = (one: PlannedPlates) =>
      plateOf(ADULT, one, nothingEaten(one), new Map())?.atLeast;
    expect(isAtLeast(with15)).toBe(true);
    expect(isAtLeast(with14)).toBe(false);
  });
});
