// Can the planner feed three people for a week from the starting content alone? The same way as "Plan more days" does it.
import { describe, expect, test } from "vitest";
import { SLOTS, type Slot } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import type { Candidate } from "@/domain/rotation";
import {
  type Dish,
  type Planning,
  planOpen,
  type UsualMeal,
} from "@/features/meals/planner";
import { planDates } from "@/lib/dates";
import { DAY } from "../../tests/database/sample";
import { starterIds } from "./add-starter-content";
import { SERVINGS } from "./recipes";
import {
  FOOD_KEYS,
  foodOf,
  gramsOf,
  per100gOf,
  planRecipeOf,
  RECIPE_KEYS,
  recipeOf,
  starterSides,
} from "./starter";

const idOf = await starterIds("11111111-1111-4111-8111-111111111111");
const MONDAY = "2026-12-21";
const PEOPLE = ["adult1", "adult2", "teen"] as const;
type Who = (typeof PEOPLE)[number];
const ID: Record<Who, string> = {
  adult1: "00000000-0000-4000-8000-000000000001",
  adult2: "00000000-0000-4000-8000-000000000002",
  teen: "00000000-0000-4000-8000-000000000003",
};
const FRESH = ["produce", "meat_fish", "dairy_eggs", "bakery"];

const dishes = RECIPE_KEYS.map((key): Dish => {
  const recipe = planRecipeOf(key, idOf);
  const needs = recipeOf(key).parts.flatMap((part) => part.needs);
  const proteinIn = new Map<string, number>();
  for (const need of needs)
    proteinIn.set(
      need[0],
      (proteinIn.get(need[0]) ?? 0) +
        (gramsOf(need)?.grams ?? 0) * per100gOf(foodOf(need[0])).proteinG,
    );
  const per = (macro: "kcal" | "proteinG") =>
    recipe.parts.reduce((sum, part) => sum + part.totals[macro], 0) / SERVINGS;
  const candidate: Candidate = {
    id: recipe.id,
    title: recipe.title,
    slots: recipeOf(key).slots,
    kcal: per("kcal"),
    proteinG: per("proteinG"),
    mainProteinId:
      [...proteinIn].sort((a, b) => b[1] - a[1]).map(([id]) => id)[0] ?? null,
    ingredients: needs.map(([food]) => ({
      productId: idOf(`food:${food}`),
      foodGroup: foodOf(food).group,
      isFresh: FRESH.includes(foodOf(food).aisle),
    })),
    lastCookedOn: null,
    ratings: {},
  };
  return {
    candidate,
    recipe,
    shortTitle: recipeOf(key).shortTitle,
    minutes: recipeOf(key).minutes,
    isArchived: false,
  };
});
const sides = starterSides(idOf);
const planning = (usual: UsualMeal[]): Planning => ({
  dishes,
  usual,
  sides,
  targets: PEOPLE.map((who) => ({
    ...DAY[who].day,
    eaterId: ID[who],
    from: "2026-01-01",
  })),
  daySlots: [],
  sideGroups: Object.fromEntries(
    FOOD_KEYS.map((key) => [idOf(`food:${key}`), foodOf(key).group]),
  ),
  reactions: [],
  home: {},
});
const eaters = PEOPLE.map((who) => ({
  id: ID[who],
  name: DAY[who].name,
  targetMode: DAY[who].mode,
  userId: null,
}));
const week = (days: number, usual: UsualMeal[] = []) =>
  planOpen(
    planning(usual),
    { eaters, cooldownDays: 14, meals: [] },
    planDates(MONDAY, days).flatMap((date) =>
      SLOTS.map((slot) => ({ date, slot })),
    ),
  );

const plateOf = (meal: PlannedMealInput, who: Who) => {
  const sum = { kcal: 0, proteinG: 0 };
  for (const { eaterId, position, grams } of meal.portions) {
    const part = meal.components.find((c) => c.position === position);
    if (eaterId !== ID[who] || !part) continue;
    sum.kcal += (part.kcal * grams) / 100;
    sum.proteinG += (part.proteinG * grams) / 100;
  }
  for (const { eaterId, productId, grams } of meal.boosters) {
    const side = sides.find((s) => s.productId === productId);
    if (eaterId !== ID[who] || !side) continue;
    sum.kcal += (side.per100g.kcal * grams) / 100;
    sum.proteinG += (side.per100g.proteinG * grams) / 100;
  }
  return sum;
};
const daysOf = (meals: PlannedMealInput[], who: Who) =>
  [...new Set(meals.map((meal) => meal.date))].map((date) =>
    meals
      .filter((meal) => meal.date === date)
      .map((meal) => plateOf(meal, who))
      .reduce((a, b) => ({
        kcal: a.kcal + b.kcal,
        proteinG: a.proteinG + b.proteinG,
      })),
  );

const atSchool: UsualMeal[] = [1, 2, 3, 4, 5].map((weekday) => ({
  eaterId: ID.teen,
  weekday,
  slot: "lunch",
  from: "2026-01-01",
  isAway: true,
  estimate: null,
}));

describe("a week from the starting recipes", () => {
  const meals = week(7);

  test("has every meal, and no dinner twice", () => {
    expect(meals).toHaveLength(21);
    for (const slot of SLOTS) {
      const titles = meals
        .filter((meal) => meal.slot === slot)
        .map((meal) => meal.title);
      expect(new Set(titles).size).toBe(7);
    }
  });

  test("changes the main food: none more than twice at dinner", () => {
    const main = meals
      .filter((meal) => meal.slot === "dinner")
      .map(
        (meal) =>
          dishes.find((dish) => dish.recipe.id === meal.recipeId)?.candidate
            .mainProteinId,
      );
    for (const food of main)
      expect(main.filter((other) => other === food).length).toBeLessThan(3);
  });

  test.each(PEOPLE)("feeds %s every day", (who) => {
    const { day } = DAY[who];
    const days = daysOf(meals, who);
    if (process.env.SHOW)
      console.log(
        who,
        `${days.filter((d) => d.proteinG >= day.proteinG - 5).length} of 7 days with ${day.proteinG} g;`,
        days
          .map((d) => `${Math.round(d.kcal)}/${Math.round(d.proteinG)}`)
          .join(" "),
        `sides: ${meals.flatMap((m) => m.boosters.filter((b) => b.eaterId === ID[who])).length}`,
      );
    for (const { kcal, proteinG } of days) {
      expect(kcal).toBeGreaterThanOrEqual(day.kcalMin * 0.98);
      if (day.kcalMax) expect(kcal).toBeLessThanOrEqual(day.kcalMax * 1.02);
      expect(proteinG).toBeGreaterThanOrEqual(day.proteinG - 5);
    }
  });

  test("puts ordinary amounts on the plates", () => {
    const servingOf = (meal: PlannedMealInput, position: number) =>
      (dishes.find((dish) => dish.recipe.id === meal.recipeId)?.recipe.parts[
        position
      ]?.cookedG ?? 0) / SERVINGS;
    for (const meal of meals)
      for (const { position, grams } of meal.portions) {
        expect(grams).toBeGreaterThan(0);
        expect(grams, `${meal.title} ${position}`).toBeLessThanOrEqual(
          2.5 * servingOf(meal, position) + 5,
        );
      }
  });

  test("works with the teen at school for lunch", () => {
    const school = week(7, atSchool);
    expect(school).toHaveLength(21);
    const lunches = school.filter((meal) => meal.slot === ("lunch" as Slot));
    expect(
      lunches.filter((meal) =>
        meal.portions.some((portion) => portion.eaterId === ID.teen),
      ),
    ).toHaveLength(2);
  });
});
