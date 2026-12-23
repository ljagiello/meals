import { expect, it } from "vitest";
import { mealForSizing, otherMeals } from "./portioning";

const row = {
  state: "planned",
  kcal: null,
  proteinG: null,
  plannedKcal: 300,
  plannedProteinG: 10,
};

it("a meal with missing nutrition counts only if it is at least half an ordinary one", () => {
  expect(mealForSizing(row, 800)).toEqual({ kcal: 300, proteinG: 10 });
  expect(mealForSizing({ ...row, missingCount: 2 }, 800)).toBeNull();
  expect(mealForSizing({ ...row, missingCount: 1 }, 500)).toEqual({
    kcal: 300,
    proteinG: 10,
  });
  const eaten = {
    ...row,
    state: "changed",
    kcal: 0,
    proteinG: 0,
    missingCount: 3,
  };
  expect(mealForSizing(eaten, 800)).toBeNull();
});

it("a skipped meal is a real zero, an unknown one is not a number", () => {
  const skipped = { ...row, state: "skipped", kcal: 0, proteinG: 0 };
  expect(mealForSizing(skipped, 800)).toEqual({ kcal: 0, proteinG: 0 });
  expect(mealForSizing({ ...row, state: "unknown" }, 800)).toBeNull();
});

it("otherMeals leaves out the meal being planned and those nobody planned", () => {
  const day = [
    { ...row, slot: "breakfast" as const },
    { ...row, slot: "lunch" as const, state: "none", plannedKcal: null },
    { ...row, slot: "dinner" as const },
  ];
  expect(otherMeals(day, "dinner")).toEqual([
    { slot: "breakfast", macros: { kcal: 300, proteinG: 10 } },
  ]);
});
