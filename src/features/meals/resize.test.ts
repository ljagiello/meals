import { describe, expect, it } from "vitest";
import { SLOTS } from "@/domain/drafts";
import type { PlannedMealInput } from "@/domain/plan";
import { addDays } from "@/lib/dates";
import type { Meal } from "./meal";
import {
  joinMeal,
  leaveMeal,
  type Planning,
  planMeal,
  planOpen,
  withNobody,
} from "./planner";
import { resized } from "./resize";
import {
  A1,
  A2,
  DISHES,
  dish,
  eaters,
  grams,
  nextId,
  planning,
  plate,
  RECIPES,
  stored,
  TEEN,
  targets,
} from "./test/sample";

const TODAY = "2026-12-22";
const day = (n: number) => addDays(TODAY, n);
const EARLY = { today: TODAY, hour: 7 };
const people = { eaters, cooldownDays: 14, meals: [] };
/** Whole days as "Plan more days" makes them. */
const week = (data: Planning, days: number[]): Meal[] =>
  planOpen(
    data,
    people,
    days.flatMap((n) => SLOTS.map((slot) => ({ date: day(n), slot }))),
  ).map((plan) => stored(plan));
/** The first plan was made with a starting value; these are the real numbers. `from` = the day they start. */
const START = targets.map((t) => ({
  ...t,
  kcalMin: 1850,
  kcalTarget: 2000,
  kcalMax: t.kcalMax && 2150,
  proteinG: t.eaterId === TEEN ? 55 : 100,
}));
const first = planning({ targets: START });
const real = (from: string) =>
  planning({
    targets: [...START, ...targets.map((t) => ({ ...t, from }))],
  });
const run = (data: Planning, meals: Meal[], how = EARLY) =>
  resized(data, { eaters, meals }, how);
/** The meals as they are after the new plans were saved. */
const saved = (meals: Meal[], plans: PlannedMealInput[]): Meal[] =>
  meals.map((meal) => {
    const plan = plans.find((p) => p.id === meal.plan.id);
    return plan ? { ...meal, plan: { ...plan, expected: null } } : meal;
  });
const at = (meals: Meal[], n: number, slot: string): Meal => {
  const meal = meals.find(
    (m) => m.plan.date === day(n) && m.plan.slot === slot,
  );
  if (!meal) throw new Error(`No ${slot} on day ${n}`);
  return meal;
};
const cooked = (plan: PlannedMealInput) =>
  plan.components.map((c) => c.cookedG);
const served = (plan: PlannedMealInput) =>
  plan.components.map((c) =>
    plan.portions
      .filter((p) => p.position === c.position)
      .reduce((sum, p) => sum + p.grams, 0),
  );
const closeTo = (numbers: number[]) => numbers.map((n) => expect.closeTo(n, 0));

describe("new portions for planned meals", () => {
  it("changes nothing while the targets are the same, sides included", () => {
    const meals = week(planning(), [0, 1, 2, 3, 4, 5, 6]);
    expect(meals.some((m) => m.plan.boosters.length > 0)).toBe(true);
    expect(run(planning(), meals)).toEqual([]);
  });

  it("gives the plates of a fresh plan, with the same dishes, sides and people", () => {
    const meals = week(first, [0, 1, 2, 3]);
    const plans = run(real(TODAY), meals);
    expect(plans.length).toBeGreaterThan(6);
    const now = saved(meals, plans);
    for (const [i, { plan }] of now.entries()) {
      const was = meals[i]?.plan;
      expect({ ...plan, components: [], portions: [] }).toEqual({
        ...was,
        components: [],
        portions: [],
      });
      expect(cooked(plan)).toEqual(closeTo(served(plan)));
    }
    // The same plates as if these dishes were planned today for the first time, wherever that would choose the same sides.
    const fresh = planOpen(
      real(TODAY),
      people,
      now.map((m) => m.plan),
      now.flatMap(({ plan: { date, slot, recipeId } }) =>
        recipeId ? [{ date, slot, recipeId }] : [],
      ),
    );
    let compared = 0;
    for (const { plan } of now) {
      const again = fresh.find(
        (f) => f.date === plan.date && f.slot === plan.slot,
      );
      expect(again?.recipeId).toBe(plan.recipeId);
      const sidesOf = (list: PlannedMealInput[], who: string) =>
        list
          .filter((p) => p.date === plan.date)
          .flatMap((p) => p.boosters.filter((b) => b.eaterId === who));
      for (const { id } of eaters) {
        const mine = sidesOf(
          now.map((m) => m.plan),
          id,
        );
        if (JSON.stringify(mine) !== JSON.stringify(sidesOf(fresh, id)))
          continue;
        compared++;
        expect(grams(plan, id)).toEqual(again && grams(again, id));
      }
    }
    expect(compared).toBeGreaterThan(12);
    // Where a fresh plan would add a side, the day stays lower, but by no more than one side brings.
    const kcalOf = (list: PlannedMealInput[], date: string, who: string) =>
      list
        .filter((p) => p.date === date)
        .reduce((sum, p) => sum + plate(p, who).kcal, 0);
    const behind = [0, 1, 2, 3].flatMap((n) =>
      eaters.map(
        ({ id }) =>
          kcalOf(fresh, day(n), id) -
          kcalOf(
            now.map((m) => m.plan),
            day(n),
            id,
          ),
      ),
    );
    expect(Math.max(...behind)).toBeLessThan(160);
    // Sides really are kept: a fresh plan has others. If this fails, they are planned anew.
    const allSides = (list: PlannedMealInput[]) => list.map((p) => p.boosters);
    expect(allSides(now.map((m) => m.plan))).not.toEqual(allSides(fresh));
    // And they are bigger than before for the first adult, who needs more now.
    const total = (list: Meal[], who: string) =>
      list.reduce((sum, m) => sum + plate(m.plan, who).kcal, 0);
    expect(total(now, A1)).toBeGreaterThan(total(meals, A1) * 1.03);
  });

  it("gives the same portions when it runs again, also after half of it", () => {
    const meals = week(first, [0, 1, 2]);
    const plans = run(real(TODAY), meals);
    expect(run(real(TODAY), saved(meals, plans))).toEqual([]);
    const half = saved(meals, plans.slice(0, 4));
    const again = saved(half, run(real(TODAY), half));
    expect(again.map((m) => m.plan.portions)).toEqual(
      saved(meals, plans).map((m) => m.plan.portions),
    );
  });

  it("counts new targets from the day they start", () => {
    const meals = week(first, [0, 1, 2]);
    const plans = run(real(day(2)), meals);
    expect(new Set(plans.map((p) => p.date))).toEqual(new Set([day(2)]));
  });

  it("says what was on the screen, with the people at the table", () => {
    const meals = week(first, [1]);
    const dinner = at(meals, 1, "dinner");
    dinner.plan = leaveMeal(dinner.plan, A2, null);
    const plan = run(real(TODAY), meals).find((p) => p.id === dinner.plan.id);
    expect(plan?.expected?.eating.toSorted()).toEqual([A1, TEEN].toSorted());
  });
});

describe("what a resize leaves alone", () => {
  const meals = week(first, [0, 1]);
  // A dinner that would change, or staying the same would prove nothing.
  const mine = at(meals, 1, "dinner");
  it("would change that dinner", () =>
    expect(run(real(TODAY), meals).map((p) => p.id)).toContain(mine.plan.id));
  const withMine = (change: Partial<Meal>) =>
    meals.map((m) => (m === mine ? { ...m, ...change } : m));
  const part = mine.plan.components[0];
  const cases: [string, Partial<Meal>][] = [
    ["eaten", { status: "cooked" }],
    ["canceled", { status: "cancelled", plan: withNobody(mine.plan) }],
    [
      "weighed",
      {
        plan: {
          ...mine.plan,
          components: mine.plan.components.map((c) =>
            c === part ? { ...c, cookedGMeasured: true } : c,
          ),
        },
      },
    ],
    [
      "set by hand for one person",
      {
        plan: {
          ...mine.plan,
          portions: mine.plan.portions.map((p) => ({
            ...p,
            isLocked: p.eaterId === TEEN,
          })),
        },
      },
    ],
  ];
  for (const [name, change] of cases)
    it(`a meal that was ${name}; the others still follow`, () => {
      const changed = run(real(TODAY), withMine(change)).map((p) => p.id);
      expect(changed).not.toContain(mine.plan.id);
      expect(changed).toContain(at(meals, 0, "dinner").plan.id);
    });

  it("what was on the table before now today, and everything before today", () => {
    const slots = (hour: number, today = TODAY) =>
      run(real(TODAY), week(first, [0]), { today, hour })
        .map((p) => p.slot)
        .toSorted();
    expect(slots(9)).toEqual(["breakfast", "dinner", "lunch"]);
    expect(slots(10)).toEqual(["dinner", "lunch"]);
    expect(slots(14)).toEqual(["dinner"]);
    expect(slots(23)).toEqual(["dinner"]);
    expect(slots(7, day(1))).toEqual([]);
  });

  it("dishes without any nutrition: everybody keeps an ordinary serving", () => {
    const unknown = dish(RECIPES.onePot, [
      "meat",
      "root",
      "pulses",
      "puree",
      "oil",
    ]);
    const data = (t: Planning["targets"]) =>
      planning({ targets: t, dishes: [unknown] });
    const one = planOpen(data(START), people, [
      { date: day(1), slot: "dinner" },
    ]).map((plan) => stored(plan));
    expect(one).toHaveLength(1);
    expect(run(data(targets), one)).toEqual([]);
  });

  it("a meal whose recipe is gone", () => {
    const gone = { ...real(TODAY), dishes: [] };
    expect(run(gone, meals)).toEqual([]);
  });
});

describe("the other meals of the day", () => {
  const meals = week(first, [1]);
  const lunch = at(meals, 1, "lunch");
  const dinnerOf = (list: Meal[], data = real(TODAY)) => {
    const { plan } = at(saved(list, run(data, list)), 1, "dinner");
    return plate(plan, A1).kcal;
  };
  const row = (kcal: number | null, state: string) => ({
    eaterId: A1,
    date: day(1),
    slot: "lunch" as const,
    state,
    kcal,
    proteinG: kcal && kcal / 20,
    plannedKcal: 100,
    plannedProteinG: 5,
    missingCount: 0,
  });

  it("a weighed lunch twice as big makes the dinner smaller", () => {
    const big = {
      ...lunch,
      plan: {
        ...lunch.plan,
        components: lunch.plan.components.map((c) => ({
          ...c,
          cookedGMeasured: true,
          kcal: c.kcal * 2,
        })),
      },
    };
    const same = {
      ...lunch,
      plan: {
        ...lunch.plan,
        components: lunch.plan.components.map((c) => ({
          ...c,
          cookedGMeasured: true,
        })),
      },
    };
    const dinnerAfter = (one: Meal) =>
      dinnerOf(meals.map((m) => (m === lunch ? one : m)));
    expect(dinnerAfter(big)).toBeLessThan(dinnerAfter(same) - 50);
  });

  it("the old portions of a lunch that changes too do not matter, what somebody recorded does", () => {
    const dinnerWith = (daySlots: Planning["daySlots"]) =>
      dinnerOf(meals, { ...real(TODAY), daySlots });
    expect(dinnerWith([row(null, "planned")])).toBe(dinnerWith([]));
    expect(dinnerWith([row(1500, "elsewhere")])).toBeLessThan(
      dinnerWith([]) - 50,
    );
    const plans = (daySlots: Planning["daySlots"]) =>
      run({ ...real(TODAY), daySlots }, meals).map((p) => p.portions);
    // Breakfast does not count on a lunch that is still to be planned anew.
    expect(plans([row(null, "planned")])).toEqual(plans([]));
  });
});

describe("people who eat elsewhere", () => {
  it("stay away with their estimate, get no plate, and nothing is cooked for them", () => {
    const meals = week(first, [1]);
    const dinner = at(meals, 1, "dinner");
    const guess = {
      name: "Test",
      source: "size",
      kcalLow: 500,
      kcal: 700,
      kcalHigh: 900,
      proteinLow: 20,
      proteinG: 30,
      proteinHigh: 40,
      missingCount: 0,
    } as const;
    dinner.plan = leaveMeal(dinner.plan, TEEN, guess);
    const plan = run(real(TODAY), meals).find((p) => p.id === dinner.plan.id);
    if (!plan) throw new Error("The dinner did not change");
    expect(plan.eaters.find((e) => e.eaterId === TEEN)).toEqual({
      eaterId: TEEN,
      status: "away",
      estimate: guess,
    });
    expect(grams(plan, TEEN)).toEqual([]);
    expect(cooked(plan)).toEqual(closeTo(served(plan)));
  });
});

describe("sides", () => {
  it("stay to the gram, and the dish is sized around them", () => {
    const alone = planMeal(first, people, {
      newId: nextId(),
      date: day(1),
      slot: "dinner",
      recipeId: DISHES.threeParts.recipe.id,
      meal: null,
    });
    const milk = first.sides.find((s) => s.name === "milk");
    if (!milk) throw new Error("No milk");
    const side = { eaterId: A1, productId: milk.productId, grams: 500 };
    const kcalOf = (boosters: PlannedMealInput["boosters"]) => {
      const [plan] = run(real(TODAY), [stored({ ...alone, boosters })]);
      if (!plan) throw new Error("Nothing changed");
      expect(plan.boosters).toEqual(boosters);
      return plate(plan, A1).kcal - (boosters.length > 0 ? 310 : 0);
    };
    // 500 g of milk are 310 kcal. With breakfast and lunch open, a third of that or so comes off this dinner's dish.
    const less = kcalOf([]) - kcalOf([side]);
    expect(less).toBeGreaterThan(80);
    expect(less).toBeLessThan(330);
  });
});

describe("leftovers", () => {
  const at1 = {
    newId: nextId(),
    date: day(1),
    slot: "dinner" as const,
    recipeId: DISHES.onePot.recipe.id,
    meal: null,
  };
  const dinnerPlan = planMeal(first, people, at1);
  const lunchPlan = planMeal(first, people, {
    ...at1,
    newId: nextId(),
    date: day(2),
    slot: "lunch",
  });
  const lunch = stored({ ...lunchPlan, leftoverOf: dinnerPlan.id });
  const dinner = stored({
    ...dinnerPlan,
    extraServings: 3,
    components: dinnerPlan.components.map((c, i) => ({
      ...c,
      cookedG: c.cookedG + (lunchPlan.components[i]?.cookedG ?? 0),
    })),
  });

  it("the dinner is cooked for both, the lunch stays its leftovers", () => {
    const [big, small, ...rest] = run(real(TODAY), [lunch, dinner]);
    if (!big || !small) throw new Error("Not both changed");
    expect(rest).toEqual([]);
    expect([big.id, small.id]).toEqual([dinner.plan.id, lunch.plan.id]);
    expect(small.leftoverOf).toBe(big.id);
    expect(big.extraServings).toBe(3);
    expect(cooked(small)).toEqual(closeTo(served(small)));
    expect(cooked(big)).toEqual(
      closeTo([(served(big)[0] ?? 0) + (served(small)[0] ?? 0)]),
    );
    expect(cooked(small)[0]).toBeGreaterThan(cooked(lunch.plan)[0] ?? 0);
    // What is bought is the recipe times this factor: 2150 g cooked for a factor of 1.
    for (const { components } of [big, small])
      expect(components[0]?.batchFactor).toBeCloseTo(
        (components[0]?.cookedG ?? 0) / 2150,
        3,
      );
    const now = saved([dinner, lunch], [big, small]);
    expect(run(real(TODAY), now)).toEqual([]);
  });

  it("the dinner follows a lunch that changes only later", () => {
    const [big, ...rest] = run(real(day(2)), [dinner, lunch]);
    expect(rest).toHaveLength(1);
    expect(big?.id).toBe(dinner.plan.id);
    expect(big?.portions.map((p) => p.grams)).toEqual(
      dinner.plan.portions.map((p) => p.grams),
    );
  });

  it("of a pot that is cooked, weighed or gone stay as they are", () => {
    const weighed = {
      ...dinner,
      plan: {
        ...dinner.plan,
        components: dinner.plan.components.map((c) => ({
          ...c,
          cookedGMeasured: true,
        })),
      },
    };
    const eaten: Meal = { ...dinner, status: "cooked" };
    for (const meals of [[weighed, lunch], [eaten, lunch], [lunch]])
      expect(run(real(TODAY), meals)).toEqual([]);
  });

  it("wanted without a planned meal are still cooked on top", () => {
    const extra = stored({
      ...dinnerPlan,
      extraServings: 2,
      components: dinnerPlan.components.map((c) => ({
        ...c,
        cookedG: c.cookedG + 1075,
      })),
    });
    const [plan] = run(real(TODAY), [extra]);
    if (!plan) throw new Error("Nothing changed");
    // 2150 g for 4: two servings are 1075 g.
    expect(cooked(plan)).toEqual(closeTo([(served(plan)[0] ?? 0) + 1075]));
  });

  it("somebody joins a lunch of leftovers after all: the dinner is cooked for them too", () => {
    const without = stored(leaveMeal(lunch.plan, A1, null));
    const plan = joinMeal(first, people, without, A1);
    expect(plan.leftoverOf).toBe(dinner.plan.id);
    expect(grams(plan, A1)).toEqual(grams(lunch.plan, A1));
  });
});

describe("after a recipe was changed", () => {
  it("only its meals change: new parts, new plates, new amounts", () => {
    const meals = week(first, [1, 2]);
    const { onePot } = DISHES;
    const mine = meals.filter((m) => m.plan.recipeId === onePot.recipe.id);
    expect(mine.length).toBeGreaterThan(0);
    const changed = dish(RECIPES.threeParts);
    const data = planning({
      targets: START,
      dishes: Object.values(DISHES).map((d) =>
        d === onePot
          ? { ...d, recipe: { ...changed.recipe, id: onePot.recipe.id } }
          : d,
      ),
    });
    const how = { ...EARLY, recipeId: onePot.recipe.id };
    const plans = run(data, meals, how);
    expect(plans.map((p) => p.id).toSorted()).toEqual(
      mine.map((m) => m.plan.id).toSorted(),
    );
    for (const plan of plans) {
      expect(plan.components.map((c) => c.recipeComponentId)).toEqual(
        changed.recipe.parts.map((p) => p.recipeComponentId),
      );
      expect(cooked(plan)).toEqual(closeTo(served(plan)));
    }
    expect(run(data, saved(meals, plans), how)).toEqual([]);
    // With new targets it is all of them, but asked for one recipe only that one.
    expect(run(real(TODAY), meals, how).length).toBe(mine.length);
  });

  it("written down for twice as many, the plates stay and half of the recipe is cooked", () => {
    const meals = week(first, [1, 2]);
    const { onePot } = DISHES;
    const mine = meals.filter((m) => m.plan.recipeId === onePot.recipe.id);
    expect(mine.length).toBeGreaterThan(0);
    const { recipe } = onePot;
    const twice = {
      ...recipe,
      servings: recipe.servings * 2,
      parts: recipe.parts.map((part) => ({
        ...part,
        cookedG: part.cookedG * 2,
        totals: {
          kcal: part.totals.kcal * 2,
          proteinG: part.totals.proteinG * 2,
          carbsG: part.totals.carbsG * 2,
          fatG: part.totals.fatG * 2,
          fiberG: part.totals.fiberG * 2,
        },
      })),
    };
    const data = planning({
      targets: START,
      dishes: Object.values(DISHES).map((d) =>
        d === onePot ? { ...d, recipe: twice } : d,
      ),
    });
    const how = { ...EARLY, recipeId: recipe.id };
    const plans = run(data, meals, how);
    // The cooking page multiplies the recipe by batchFactor: without a new one it would show twice the food.
    expect(plans.length).toBe(mine.length);
    for (const plan of plans) {
      const before = mine.find((m) => m.plan.id === plan.id)?.plan;
      if (!before) throw new Error("Not one of its meals");
      expect(cooked(plan)).toEqual(closeTo(cooked(before)));
      expect(served(plan)).toEqual(closeTo(served(before)));
      for (const [i, part] of plan.components.entries())
        expect(part.batchFactor).toBeCloseTo(
          (before.components[i]?.batchFactor ?? 0) / 2,
          2,
        );
    }
    expect(run(data, saved(meals, plans), how)).toEqual([]);
  });
});
