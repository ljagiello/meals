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
    // One side at most, a serving at most, and the dish beside it stays nearly as large as without.
    for (const { eaterId, ...diner } of diners) {
      const own = together.boosters.filter((b) => b.eaterId === eaterId);
      const [side] = own;
      if (!side || !diner.sizing || eaterId === "teen") continue;
      expect(own, eaterId).toHaveLength(1);
      const { servingG = 0 } =
        sides.find((s) => s.productId === side.productId) ?? {};
      expect([servingG / 2, servingG], eaterId).toContain(side.grams);
      const { mode, day, otherMeals } = diner.sizing;
      const without = portionFor(
        parts,
        { id: eaterId, mode, day: { ...day, proteinG: 0 }, otherMeals },
        slot,
        [],
      ).grams;
      const mainKcal = (gramsOf: (position: number) => number) =>
        parts.reduce(
          (sum, part, position) =>
            part.role === "veg" || part.role === "sauce"
              ? sum
              : sum + (part.per100g.kcal * gramsOf(position)) / 100,
          0,
        );
      const share =
        mainKcal(
          (position) =>
            together.portions.find(
              (p) => p.eaterId === eaterId && p.position === position,
            )?.grams ?? 0,
        ) / mainKcal((position) => without[parts[position]?.id ?? ""] ?? 0);
      expect(share, eaterId).toBeGreaterThanOrEqual(0.9 - 1e-3);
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
      const serving = sides.find((s) => s.productId === plate.side?.productId);
      if (plate.side)
        expect(plate.side.grams, message).toBeLessThanOrEqual(
          serving?.servingG ?? 0,
        );
      if (plate.floorAdditions.length > 0)
        expect(plate.side, message).toBeNull();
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

  it("gives a whole serving if the dish stays large beside it, else half of one, and leaves the rest of the protein missing", () => {
    const dish = [part("protein", 120, 250, 14), part("carb", 320, 183, 4.4)];
    const cheese = {
      productId: "cheese",
      name: "Cheese",
      servingG: 150,
      per100g: { kcal: 80, proteinG: 11, carbsG: 4, fatG: 2 },
      isSupplement: false,
    };
    const at = (kcal: number, proteinG: number) =>
      withSide(dish, person(kcal, proteinG), "dinner", [cheese]);
    const large = at(885, 80);
    expect(large.side?.grams).toBe(150);
    expect(large.proteinGapG).toBeGreaterThan(20);
    // The dish gets smaller as one, not by less of one part, and stays inside the calories.
    expect(large.grams.protein).toBeLessThan(120);
    expect((large.grams.protein ?? 0) / 120).toBeCloseTo(
      (large.grams.carb ?? 0) / 320,
      1,
    );
    expect(large.total.kcal).toBeLessThanOrEqual(885 * 1.05 + 1e-6);
    // 120 kcal are much of a small meal.
    expect(at(600, 60).side?.grams).toBe(75);
  });

  it("adds what a floor needs, and then nothing more for protein", () => {
    const side = (name: string, kcal: number, proteinG: number) => ({
      productId: name,
      name,
      servingG: 100,
      per100g: { kcal, proteinG, carbsG: 0, fatG: 0 },
      isSupplement: false,
    });
    const soup = [part("mixed", 400, 60, 1)];
    const { day } = person(700, 60);
    const plate = withSide(
      soup,
      {
        id: "somebody",
        mode: "floor",
        day: { ...day, kcalMax: null },
        otherMeals: [],
      },
      "dinner",
      [side("bread", 250, 9), side("cheese", 80, 25)],
    );
    // The soup grows as far as it can before anything is added.
    expect(plate.grams.mixed).toBe(850);
    expect(plate.floorAdditions.map((s) => [s.name, s.grams])).toEqual([
      ["bread", 100],
    ]);
    expect(plate.floorMet).toBe(true);
    expect(plate.proteinGapG).toBeGreaterThan(20);
    expect(plate.side).toBeNull();
  });

  it("takes a little of the filling off a plate, not a whole tortilla", () => {
    const dish = [part("protein", 250, 160, 10), part("carb", 98, 306, 8, 49)];
    // 0.85 of the dish: two tortillas after rounding, a little too many calories.
    const { grams } = portionFor(dish, person(595), "dinner", []);
    expect(grams.carb).toBe(98);
    expect(grams.protein).toBeLessThan(0.85 * 250);
  });
});
