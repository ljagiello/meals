// Nothing is bent for protein and nobody gets a pile of sides: do people still get enough, whatever they like and have cooked lately?
import { expect, test } from "vitest";
import { starterIds } from "@/content/add-starter-content";
import {
  planRecipeOf,
  RECIPE_KEYS,
  recipeOf,
  starterSides,
} from "@/content/starter";
import { type Dish, planOpen } from "@/features/meals/planner";
import { addDays, planDates } from "@/lib/dates";
import { DAY } from "../../tests/database/sample";
import { SLOTS } from "./drafts";

const WEEKS = 60;
const MONDAY = "2026-12-21";
const PEOPLE = ["adult1", "adult2", "teen"] as const;
const ID = {
  adult1: "00000000-0000-4000-8000-000000000001",
  adult2: "00000000-0000-4000-8000-000000000002",
  teen: "00000000-0000-4000-8000-000000000003",
};
const idOf = await starterIds("11111111-1111-4111-8111-111111111111");
const sides = starterSides(idOf);

let seed = 11;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
/** Some of the starter recipes, with opinions and a history. */
const someDishes = (): Dish[] =>
  RECIPE_KEYS.filter(() => random() < 0.6).map((key) => {
    const recipe = planRecipeOf(key, idOf);
    const perServing = (macro: "kcal" | "proteinG") =>
      recipe.parts.reduce((sum, part) => sum + part.totals[macro], 0) /
      recipe.servings;
    return {
      recipe,
      shortTitle: null,
      minutes: null,
      isArchived: false,
      candidate: {
        id: recipe.id,
        title: recipe.title,
        slots: recipeOf(key).slots,
        kcal: perServing("kcal"),
        proteinG: perServing("proteinG"),
        mainProteinId: null,
        ingredients: [],
        lastCookedOn:
          random() < 0.5
            ? null
            : addDays(MONDAY, -1 - Math.floor(random() * 19)),
        ratings: Object.fromEntries(
          PEOPLE.map((who) => [ID[who], Math.floor(random() * 3)]),
        ),
      },
    };
  });

test("everybody reaches protein on at least 95 of 100 days, and the calories on all of them", () => {
  const days = { adult1: 0, adult2: 0, teen: 0 };
  const enough = { adult1: 0, adult2: 0, teen: 0 };
  for (let week = 0; week < WEEKS; week++) {
    const dates = planDates(MONDAY, 7);
    const meals = planOpen(
      {
        dishes: someDishes(),
        usual: [],
        sides,
        sideGroups: {},
        targets: PEOPLE.map((who) => ({
          ...DAY[who].day,
          eaterId: ID[who],
          from: "2026-01-01",
        })),
        daySlots: [],
        reactions: [],
        home: {},
      },
      {
        eaters: PEOPLE.map((who) => ({
          id: ID[who],
          name: DAY[who].name,
          targetMode: DAY[who].mode,
          userId: null,
        })),
        cooldownDays: 14,
        meals: [],
      },
      dates.flatMap((date) => SLOTS.map((slot) => ({ date, slot }))),
    );
    expect(meals).toHaveLength(21);
    for (const date of dates)
      for (const who of PEOPLE) {
        const { day } = DAY[who];
        const sum = { kcal: 0, proteinG: 0 };
        for (const meal of meals.filter((m) => m.date === date)) {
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
        }
        const message = `week ${week}, ${date}, ${who}`;
        expect(sum.kcal, message).toBeGreaterThanOrEqual(day.kcalMin * 0.98);
        expect(sum.kcal, message).toBeLessThanOrEqual(
          (day.kcalMax ?? Infinity) * 1.02,
        );
        days[who]++;
        if (sum.proteinG >= day.proteinG - 5) enough[who]++;
      }
  }
  for (const who of PEOPLE)
    expect(enough[who] / days[who], who).toBeGreaterThanOrEqual(0.95);
});
