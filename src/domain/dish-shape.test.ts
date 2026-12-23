// A dish stays that dish: nobody gets a plate that is out of proportion to the recipe, whatever the day was like.
import { describe, expect, it, test } from "vitest";
import { starterIds } from "@/content/add-starter-content";
import {
  planRecipeOf,
  RECIPE_KEYS,
  recipeOf,
  starterSides,
} from "@/content/starter";
import { DAY } from "../../tests/database/sample";
import { buildMeal, type Diner, planParts } from "./build-meal";
import type { Slot } from "./drafts";
import {
  type Eater,
  macrosOf,
  type OtherMeal,
  type PlanComponent,
  portionFor,
  SLOT_SHARE,
  withSide,
} from "./portioning";

const LIMIT = 1.5;
/** Largest factor by smallest factor of the main parts. Food in whole pieces may be one piece off, in the direction that helps. */
function bend(
  parts: PlanComponent[],
  gramsOf: (part: PlanComponent, position: number) => number,
): number {
  const sizes = parts.flatMap((part, position) => {
    if (part.role === "veg" || part.role === "sauce") return [];
    const grams = gramsOf(part, position);
    const piece = part.pieceG ?? 0;
    return [
      {
        least: (grams - piece) / part.servingG,
        most: (grams + piece) / part.servingG,
      },
    ];
  });
  return (
    Math.max(...sizes.map((s) => s.least)) /
    Math.min(...sizes.map((s) => s.most))
  );
}

const idOf = await starterIds("11111111-1111-4111-8111-111111111111");
const sides = starterSides(idOf);
const PEOPLE = ["adult1", "adult2", "teen"] as const;
type Who = (typeof PEOPLE)[number];
const SLOTS = Object.keys(SLOT_SHARE) as Slot[];

/** The other two meals of the day, as a share of what they usually are. Lunch, or breakfast for a dish that is a lunch. */
const DAYS: Record<string, number | null> = {
  "nothing else known": null,
  "an ordinary day": 1,
  "a light meal before": 0.3,
  "a heavy meal before": 2,
};
const dinerOf = (who: Who, slot: Slot, size: number | null): Diner => {
  const { day, mode } = DAY[who];
  const before: Slot = slot === "lunch" ? "breakfast" : "lunch";
  const otherMeals = SLOTS.flatMap((s): OtherMeal[] => {
    if (s === slot || size === null) return [];
    const share = SLOT_SHARE[s] * (s === before ? size : 1);
    return [
      {
        slot: s,
        macros: {
          kcal: day.kcalTarget * share,
          proteinG: day.proteinG * share,
        },
      },
    ];
  });
  return {
    eaterId: who,
    away: false,
    estimate: null,
    sizing: { mode, day, otherMeals },
  };
};
const mealOf = (key: (typeof RECIPE_KEYS)[number], diners: Diner[]) =>
  buildMeal({
    id: "meal",
    date: "2026-12-23",
    slot: recipeOf(key).slots[0] ?? "dinner",
    recipe: planRecipeOf(key, idOf),
    diners,
    boosters: sides,
    expected: null,
  });

describe.each(Object.entries(DAYS))("after %s", (_, size) => {
  test.each(RECIPE_KEYS)("%s keeps its proportions", (key) => {
    const slot = recipeOf(key).slots[0] ?? "dinner";
    const parts = planParts(planRecipeOf(key, idOf));
    const diners = PEOPLE.map((who) => dinerOf(who, slot, size));
    const together = mealOf(key, diners);
    for (const who of PEOPLE) {
      const alone = mealOf(
        key,
        diners.filter((diner) => diner.eaterId === who),
      );
      for (const meal of [together, alone])
        expect(
          bend(
            parts,
            (_part, position) =>
              meal.portions.find(
                (p) => p.eaterId === who && p.position === position,
              )?.grams ?? 0,
          ),
          who,
        ).toBeLessThanOrEqual(LIMIT + 1e-6);
      // Company at the table changes nobody's plate.
      const plateOf = (meal: typeof alone) =>
        meal.portions.filter((p) => p.eaterId === who);
      expect(plateOf(together)).toEqual(plateOf(alone));
    }
    // Worked out again with the sides it has, a meal stays as it is.
    const again = mealOf(
      key,
      diners.map((diner) => ({
        ...diner,
        sides: together.boosters
          .filter((side) => side.eaterId === diner.eaterId)
          .map(({ productId, grams }) => ({
            productId,
            grams,
            per100g: sides.find((s) => s.productId === productId)?.per100g ?? {
              kcal: 0,
              proteinG: 0,
              carbsG: 0,
              fatG: 0,
            },
          })),
      })),
    );
    expect(again).toEqual(together);
    // What goes into the pot keeps its proportions too.
    expect(
      bend(parts, (_part, position) => {
        const pot = together.components.find((c) => c.position === position);
        return pot?.cookedG ?? 0;
      }),
    ).toBeLessThanOrEqual(LIMIT + 1e-6);
  });
});

describe("any dish, also an imported one", () => {
  let seed = 5;
  const between = (low: number, high: number) => {
    seed = (seed * 48271) % 2147483647;
    return low + (seed / 2147483647) * (high - low);
  };
  const ROLES = ["protein", "carb", "mixed", "veg", "sauce"] as const;
  const randomDish = (): PlanComponent[] =>
    Array.from({ length: Math.ceil(between(0, 5)) }, (_, i) => {
      const role = ROLES[Math.floor(between(0, 5))] ?? "mixed";
      const servingG = role === "sauce" ? between(2, 120) : between(40, 900);
      return {
        id: `part ${i}`,
        name: `Part ${i}`,
        role,
        per100g: {
          kcal: between(20, 500),
          proteinG: between(0, 30),
          carbsG: 0,
          fatG: 0,
        },
        servingG,
        pieceG:
          between(0, 1) < 0.25 ? servingG / Math.ceil(between(0, 4)) : null,
      };
    });
  const randomEater = (who: Who, slot: Slot): Eater => ({
    id: who,
    mode: DAY[who].mode,
    day: DAY[who].day,
    otherMeals: SLOTS.filter((s) => s !== slot && between(0, 1) < 0.7).map(
      (s) => ({
        slot: s,
        macros: { kcal: between(0, 1800), proteinG: between(0, 90) },
      }),
    ),
  });

  it("keeps its proportions, reaches a floor, and never has part of a piece", () => {
    let withSides = 0;
    for (let i = 0; i < 4000; i++) {
      const dish = randomDish();
      const slot = SLOTS[i % 3] ?? "dinner";
      const who = PEOPLE[Math.floor(i / 3) % 3] ?? "teen";
      const eater = randomEater(who, slot);
      const plate = withSide(dish, eater, slot, sides);
      if (plate.side) withSides++;
      const message = JSON.stringify({ i, who, dish, grams: plate.grams });
      for (const part of dish) {
        const steps = (plate.grams[part.id] ?? 0) / (part.pieceG ?? 0.1);
        expect(steps, message).toBeGreaterThan(0);
        expect(Math.abs(steps - Math.round(steps)), message).toBeLessThan(1e-6);
      }
      if (dish.some((part) => part.role !== "veg" && part.role !== "sauce"))
        expect(
          bend(dish, (part) => plate.grams[part.id] ?? 0),
          message,
        ).toBeLessThanOrEqual(LIMIT + 1e-6);
      if (who === "teen") expect(plate.floorMet, message).toBe(true);
    }
    expect(withSides).toBeGreaterThan(200);
  });

  const person = (kcal: number, proteinG = 0): Eater => ({
    id: "somebody",
    mode: "range",
    // One dinner is 40 % of the day.
    day: {
      kcalMin: (kcal * 0.95) / 0.4,
      kcalTarget: kcal / 0.4,
      kcalMax: (kcal * 1.05) / 0.4,
      proteinG: proteinG / 0.4,
    },
    otherMeals: [],
  });
  const part = (
    role: PlanComponent["role"],
    servingG: number,
    kcal: number,
    proteinG: number,
    pieceG: number | null = null,
  ): PlanComponent => ({
    id: role,
    name: role,
    role,
    per100g: { kcal, proteinG, carbsG: 0, fatG: 0 },
    servingG,
    pieceG,
  });

  it.each([
    // 550 g of chili is an ordinary serving, above the 350 g that are plenty of chicken; 700 g of soup is one, close to its 850 g.
    ["protein", 550],
    ["mixed", 700],
  ] as const)(
    "a big pot written as %s grows as far as its rice",
    (role, servingG) => {
      const pot = [part(role, servingG, 95, 8), part("carb", 190, 130, 3)];
      const kcal = 1.4 * (servingG * 0.95 + 190 * 1.3);
      const { grams } = portionFor(pot, person(kcal), "dinner", []);
      expect((grams[role] ?? 0) / servingG).toBeCloseTo(1.4, 1);
      expect((grams.carb ?? 0) / 190).toBeCloseTo(1.4, 1);
    },
  );

  it("does not give more sausage and fewer pierogi for protein", () => {
    const dish = [part("protein", 120, 250, 14), part("carb", 320, 183, 4.4)];
    const little = portionFor(dish, person(885, 10), "dinner", []);
    const much = portionFor(dish, person(885, 80), "dinner", []);
    expect(little.grams).toEqual({ protein: 120, carb: 320 });
    // The dish may grow inside the calories, as one.
    expect(much.grams).toEqual({ protein: 125, carb: 335 });
    expect(much.proteinGapG).toBeGreaterThan(40);
  });

  it("makes room for a side by a smaller dish, not by less of one part", () => {
    const dish = [part("protein", 120, 250, 14), part("carb", 320, 183, 4.4)];
    const eater = person(885, 45);
    const plain = portionFor(dish, eater, "dinner", []);
    const { grams, side, total } = withSide(dish, eater, "dinner", sides);
    expect(side).not.toBeNull();
    expect(grams.protein).toBeLessThan(plain.grams.protein ?? 0);
    expect((grams.protein ?? 0) / 120).toBeCloseTo((grams.carb ?? 0) / 320, 1);
    expect(total.kcal).toBeLessThanOrEqual(885 * 1.05 + 1e-6);
    expect(total.proteinG).toBeGreaterThanOrEqual(40);
    // The same as the sides alone say, so that new portions for a planned meal do not differ from the plan.
    expect(total.kcal).toBeCloseTo(
      dish.reduce(
        (sum, p) => sum + macrosOf(p.per100g, grams[p.id] ?? 0).kcal,
        side?.adds.kcal ?? 0,
      ),
      6,
    );
  });
});
