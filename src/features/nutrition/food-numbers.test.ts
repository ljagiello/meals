import { expect, test } from "vitest";
import { typedToPer100g } from "./food-numbers";

const label = {
  serving: "50",
  kcal: "190",
  fatG: "7",
  carbsG: "26",
  fiberG: "4",
  proteinG: "6",
};

test("a serving becomes 100 g, and the fiber leaves the carbs", () => {
  expect(typedToPer100g(label)).toEqual({
    per100g: {
      kcal: 380,
      fatG: 14,
      carbsG: 44,
      fiberG: 8,
      proteinG: 12,
      satFatG: null,
      sugarsG: null,
      sodiumMg: null,
    },
  });
});

test("without fiber nothing is claimed about it", () => {
  expect(typedToPer100g({ ...label, fiberG: "" })).toMatchObject({
    per100g: { carbsG: 52, fiberG: null },
  });
  expect(typedToPer100g({ ...label, fiberG: "0" })).toMatchObject({
    per100g: { carbsG: 52, fiberG: 0 },
  });
});

test("a comma is a decimal point", () => {
  expect(typedToPer100g({ ...label, proteinG: "6,5" })).toMatchObject({
    per100g: { proteinG: 13 },
  });
});

test("says what is wrong instead of saving it", () => {
  const problem = (part: Partial<typeof label>) =>
    typedToPer100g({ ...label, ...part });
  expect(problem({ serving: "0" })).toEqual({
    problem: "Serving: a number of grams.",
  });
  expect(problem({ kcal: "" })).toEqual({
    problem: "Calories: a number, 0 if none.",
  });
  expect(problem({ fiberG: "some" })).toEqual({
    problem: "Fiber: a number, or empty.",
  });
  // More nutrients than food: probably the numbers of 100 g with a serving of 30 g.
  expect(problem({ serving: "30" })).toEqual({
    problem: "These numbers don’t fit into 30 g.",
  });
});
