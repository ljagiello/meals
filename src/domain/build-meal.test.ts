import { describe, expect, it } from "vitest";
import { buildMeal, type PlanRecipe, type RecipePart } from "./build-meal";
import type { ComponentRole } from "./drafts";
import { PlannedMealInput } from "./plan";
import type { Booster, DayTarget } from "./portioning";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const part = (
  n: number,
  role: ComponentRole,
  cookedG: number,
  kcalPer100: number,
  proteinPer100: number,
  more: Partial<RecipePart> = {},
): RecipePart => ({
  recipeComponentId: uuid(n),
  name: `Part ${n}`,
  role,
  cookedG,
  cookedGMeasured: false,
  totals: {
    kcal: (kcalPer100 * cookedG) / 100,
    proteinG: (proteinPer100 * cookedG) / 100,
    carbsG: 0,
    fatG: 0,
    fiberG: 0,
  },
  fiberPartial: false,
  missingCount: 0,
  pieceG: null,
  ...more,
});
const recipe = (...parts: RecipePart[]): PlanRecipe => ({
  id: uuid(900),
  title: "Dish",
  servings: 4,
  parts,
});
const yogurt: Booster = {
  productId: uuid(800),
  name: "Yogurt",
  servingG: 200,
  per100g: { kcal: 73, proteinG: 9.5, carbsG: 3.8, fatG: 2 },
  isSupplement: false,
};
const adult: DayTarget = {
  kcalMin: 2250,
  kcalTarget: 2400,
  kcalMax: 2550,
  proteinG: 150,
};
const teen: DayTarget = {
  kcalMin: 2200,
  kcalTarget: 2500,
  kcalMax: null,
  proteinG: 140,
};
const build = (
  dish: PlanRecipe,
  over: Partial<Parameters<typeof buildMeal>[0]> = {},
) =>
  PlannedMealInput.parse(
    buildMeal({
      id: uuid(1000),
      date: "2026-12-21",
      slot: "dinner",
      recipe: dish,
      diners: [
        {
          eaterId: uuid(1),
          away: false,
          estimate: null,
          sizing: { mode: "range", day: adult, otherMeals: [] },
        },
        {
          eaterId: uuid(2),
          away: false,
          estimate: null,
          sizing: { mode: "floor", day: teen, otherMeals: [] },
        },
      ],
      boosters: [yogurt],
      expected: null,
      ...over,
    }),
  );

describe("buildMeal", () => {
  it("does not say the pot was weighed, also when the recipe was weighed once", () => {
    // Else cooking and shopping would not shrink when somebody eats out.
    const plan = build(
      recipe(part(10, "mixed", 2000, 120, 8, { cookedGMeasured: true })),
    );
    expect(plan.components[0]?.cookedGMeasured).toBe(false);
  });

  it("lists a side once per person, also when it is added for the calories and for the protein", () => {
    const plan = build(recipe(part(10, "mixed", 1200, 37, 0.8)), {
      diners: [
        {
          eaterId: uuid(2),
          away: false,
          estimate: null,
          sizing: {
            mode: "floor",
            day: { ...teen, proteinG: 250 },
            otherMeals: [],
          },
        },
      ],
    });
    // Three rounds of yogurt for the calories, two more for the protein that is still short.
    expect(plan.boosters).toEqual([
      { eaterId: uuid(2), productId: uuid(800), grams: 5 * yogurt.servingG },
    ]);
  });

  it("leaves out a part without a weight, and keeps the others", () => {
    const plan = build(
      recipe(
        part(10, "sauce", 0, 0, 0, {
          totals: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
        }),
        part(11, "mixed", 2000, 120, 8),
      ),
    );
    expect(plan.components.map((c) => c.recipeComponentId)).toEqual([uuid(11)]);
    expect(plan.portions.every((p) => p.position === 0)).toBe(true);
  });

  it("does not turn a pinch of spice into a spoonful", () => {
    const spice = part(10, "sauce", 8, 250, 10); // 2 g each
    const dressing = part(11, "sauce", 60, 400, 0); // 15 g each
    const plan = build(
      recipe(spice, dressing, part(12, "mixed", 2000, 120, 8)),
    );
    const [first, second] = plan.components;
    expect(first?.cookedG).toBeCloseTo(4, 1); // two people, half the recipe
    expect(first?.batchFactor).toBeCloseTo(0.5, 2);
    expect(second?.batchFactor).toBeCloseTo(0.5, 2);
  });

  it("serves an ordinary portion of a salad nobody knows the nutrition of, without piling up sides", () => {
    const plan = build(recipe(part(10, "veg", 800, 0, 0, { missingCount: 4 })));
    expect(plan.portions.map((p) => p.grams)).toEqual([200, 200]);
    expect(plan.boosters).toEqual([]);
  });

  it("stores one serving when nobody is at the table", () => {
    const plan = build(recipe(part(10, "mixed", 2000, 120, 8)), {
      diners: [{ eaterId: uuid(1), away: true, estimate: null, sizing: null }],
    });
    expect(plan.components[0]?.cookedG).toBe(500);
    expect(plan.portions).toEqual([]);
  });

  it("takes whole pieces off the plate, never part of one", () => {
    // 40 g wraps; the side does not fit under the most calories, so some of the wraps have to go.
    const plan = build(
      recipe(
        part(10, "protein", 300, 110, 9),
        part(11, "carb", 640, 310, 8, { pieceG: 40 }),
      ),
    );
    for (const portion of plan.portions.filter((p) => p.position === 1))
      expect(portion.grams % 40).toBe(0);
  });
});
