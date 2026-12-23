import { describe, expect, it } from "vitest";
import { SLOTS } from "@/domain/drafts";
import {
  type PlannedMealInput,
  PlannedMealInput as Shape,
} from "@/domain/plan";
import { addDays, planDates } from "@/lib/dates";
import {
  findDishes,
  joinMeal,
  leaveMeal,
  openSlots,
  type Planning,
  planMeal,
  planOpen,
  planWithoutRecipe,
  suggestions,
  toPart,
  usualSeats,
  weekdayOf,
} from "./planner";
import {
  A1,
  A2,
  ALL_FOODS,
  DISHES,
  dish,
  eaters,
  grams,
  IDS,
  nextId,
  planning,
  plate,
  RECIPES,
  stored,
  TEEN,
} from "./test/sample";

const DAY = "2026-12-21"; // a Monday
const nothing = { eaters, cooldownDays: 14, meals: [] };
const everyMeal = (days: number) =>
  planDates(DAY, days).flatMap((date) => SLOTS.map((slot) => ({ date, slot })));
const at = (
  recipe: keyof typeof DISHES,
  slot: "breakfast" | "lunch" | "dinner",
) => ({
  newId: nextId(),
  date: DAY,
  slot,
  recipeId: DISHES[recipe].recipe.id,
  meal: null,
});
const cooked = (plan: PlannedMealInput) =>
  plan.components.map((c) => Math.round(c.cookedG));
const served = (plan: PlannedMealInput) =>
  plan.components.map((c) =>
    Math.round(
      plan.portions
        .filter((p) => p.position === c.position)
        .reduce((sum, p) => sum + p.grams, 0),
    ),
  );

describe("filling days", () => {
  it("fills 7 days, three meals a day, from six recipes, and never repeats a dish on one day", () => {
    const made = planOpen(planning(), nothing, everyMeal(7));
    expect(made).toHaveLength(21);
    for (const date of planDates(DAY, 7)) {
      const titles = made.filter((m) => m.date === date).map((m) => m.title);
      expect(new Set(titles).size).toBe(3);
    }
    const dinners = made.filter((m) => m.slot === "dinner");
    for (const [i, dinner] of dinners.entries())
      expect(dinner.title).not.toBe(dinners[i + 1]?.title);
  });

  it("gives every person their day: calories inside the range, the lowest amount for the teen", () => {
    const made = planOpen(
      planning({
        dishes: Object.values(DISHES).filter((d) => d !== DISHES.light),
      }),
      nothing,
      everyMeal(5),
    );
    for (const date of planDates(DAY, 5)) {
      const day = (who: string) =>
        made
          .filter((m) => m.date === date)
          .reduce((sum, m) => sum + plate(m, who).kcal, 0);
      expect(day(A1)).toBeGreaterThan(2150);
      expect(day(A1)).toBeLessThan(2650);
      expect(day(A2)).toBeGreaterThan(1650);
      expect(day(A2)).toBeLessThan(2150);
      expect(day(TEEN)).toBeGreaterThanOrEqual(2200);
    }
  });

  it("cooks what is served, no more and no less", () => {
    for (const plan of planOpen(planning(), nothing, everyMeal(4)))
      expect(cooked(plan)).toEqual(served(plan));
  });

  it("gives dinner the dish when there is only one, and leaves the rest open", () => {
    const made = planOpen(
      planning({ dishes: [DISHES.onePot] }),
      nothing,
      everyMeal(1),
    );
    expect(made.map((m) => m.slot)).toEqual(["dinner"]);
  });

  it("plans nothing without recipes, and nothing from the archive", () => {
    expect(planOpen(planning({ dishes: [] }), nothing, everyMeal(2))).toEqual(
      [],
    );
    const archived = { ...DISHES.onePot, isArchived: true };
    expect(
      planOpen(planning({ dishes: [archived] }), nothing, everyMeal(2)),
    ).toEqual([]);
  });

  it("keeps clear of dishes that are planned already", () => {
    const tomorrow = stored(
      planMeal(planning(), nothing, { ...at("onePot", "dinner"), date: DAY }),
    );
    const [dinner] = planOpen(
      planning({ dishes: [DISHES.onePot, DISHES.almostKnown] }),
      { ...nothing, meals: [tomorrow] },
      [{ date: addDays(DAY, 1), slot: "dinner" }],
    );
    expect(dinner?.title).toBe(DISHES.almostKnown.recipe.title);
  });

  it("never offers what somebody does not want for a while, also when nothing else is left", () => {
    const dislikes: Planning["reactions"] = [
      {
        eaterId: A2,
        reaction: "dislike",
        from: DAY,
        until: addDays(DAY, 30),
        recipeId: DISHES.onePot.recipe.id,
      },
    ];
    const data = planning({ dishes: [DISHES.onePot], reactions: dislikes });
    const dinner = { date: DAY, slot: "dinner" as const };
    expect(planOpen(data, nothing, [dinner])).toEqual([]);
    expect(suggestions(data, nothing, { ...dinner, meal: null })).toEqual([]);
    const later = { ...dinner, date: addDays(DAY, 31) };
    expect(planOpen(data, nothing, [later])).toHaveLength(1);
  });

  it("keeps a dish away from everybody, also on a day when the person who put it aside eats out", () => {
    const usual: Planning["usual"] = [
      {
        eaterId: A2,
        weekday: weekdayOf(DAY),
        slot: "dinner",
        from: "2026-01-01",
        isAway: true,
        estimate: null,
      },
    ];
    const aside = {
      eaterId: A2,
      reaction: "dislike" as const,
      from: DAY,
      until: addDays(DAY, 30),
    };
    const dinner = { date: DAY, slot: "dinner" as const };
    const plans = (reaction: Planning["reactions"][number]) =>
      planOpen(
        planning({ dishes: [DISHES.onePot], usual, reactions: [reaction] }),
        nothing,
        [dinner],
      );
    const recipeId = DISHES.onePot.recipe.id;
    expect(plans({ ...aside, recipeId })).toEqual([]);
    // A food somebody does not want only counts when they are at the table.
    expect(plans({ ...aside, productId: IDS.meat })).toHaveLength(1);
  });

  it("leaves a meal alone that everybody usually eats elsewhere, and starts from the usual absences", () => {
    const usual = eaters.map((eater) => ({
      eaterId: eater.id,
      weekday: 1,
      slot: "lunch" as const,
      from: "2026-01-01",
      isAway: true,
      estimate: null,
    }));
    expect(openSlots(usual, nothing, DAY)).toEqual(["breakfast", "dinner"]);
    expect(openSlots(usual, nothing, addDays(DAY, 1))).toEqual([...SLOTS]);

    const teenOnly = usual.filter((u) => u.eaterId === TEEN);
    expect(openSlots(teenOnly, nothing, DAY)).toEqual([...SLOTS]);
    const lunch = planMeal(
      planning({ usual: teenOnly }),
      nothing,
      at("onePot", "lunch"),
    );
    expect(lunch.eaters.map((e) => e.status)).toEqual([
      "eating",
      "eating",
      "away",
    ]);
    expect(lunch.portions.map((p) => p.eaterId)).toEqual([A1, A2]);
  });

  it("follows the newest usual meal, not an older one or one that starts later", () => {
    const row = (from: string, isAway: boolean) => ({
      eaterId: TEEN,
      weekday: 1,
      slot: "lunch" as const,
      from,
      isAway,
      estimate: null,
    });
    const usual = [
      row("2026-12-01", false),
      row("2026-01-01", true),
      row("2027-01-01", true),
    ];
    const isAway = (date: string) =>
      usualSeats(usual, eaters, date, "lunch").find((s) => s.eaterId === TEEN)
        ?.away;
    expect(isAway("2026-11-30")).toBe(true);
    expect(isAway("2026-12-07")).toBe(false);
    expect(isAway("2027-01-04")).toBe(true);
  });
});

describe("one plate", () => {
  it("is bigger after a small lunch and smaller after a big one, but not for the teen", () => {
    const lunch = (kcal: number, proteinG: number): Planning["daySlots"] =>
      eaters.map((eater) => ({
        eaterId: eater.id,
        date: DAY,
        slot: "lunch",
        state: "elsewhere",
        kcal,
        proteinG,
        plannedKcal: null,
        plannedProteinG: null,
        missingCount: 0,
      }));
    const dinner = (daySlots: Planning["daySlots"]) =>
      planMeal(planning({ daySlots }), nothing, at("onePot", "dinner"));
    const small = dinner(lunch(200, 10));
    const usual = dinner([]);
    const big = dinner(lunch(1400, 60));
    expect(plate(small, A1).kcal).toBeGreaterThan(plate(usual, A1).kcal);
    expect(plate(big, A1).kcal).toBeLessThan(plate(usual, A1).kcal);
    expect(plate(big, TEEN).kcal).toBeGreaterThanOrEqual(
      plate(usual, TEEN).kcal - 1,
    );
  });

  it("is bigger after a light lunch that is planned in the same go", () => {
    const dinner = (lunch: keyof typeof DISHES) =>
      planOpen(
        planning({ sides: [] }),
        nothing,
        [],
        [
          { ...at("threeParts", "dinner"), slot: "dinner" },
          { ...at(lunch, "lunch"), slot: "lunch" },
        ],
      ).find((plan) => plan.slot === "dinner");
    const light = dinner("light");
    const heavy = dinner("onePot");
    if (!light || !heavy) throw new Error("no dinner");
    expect(plate(light, A2).kcal).toBeGreaterThan(plate(heavy, A2).kcal + 50);
  });

  it("does not grow because another dish that day has no nutrition", () => {
    const mystery = dish(RECIPES.onePot, ALL_FOODS);
    const data = planning({ dishes: [...Object.values(DISHES), mystery] });
    const lunch = planMeal(data, nothing, {
      ...at("onePot", "lunch"),
      recipeId: mystery.recipe.id,
    });
    const after = planMeal(
      data,
      { eaters, meals: [stored(lunch)] },
      at("threeParts", "dinner"),
    );
    const usual = planMeal(data, nothing, at("threeParts", "dinner"));
    for (const { id } of eaters)
      expect(grams(after, id)).toEqual(grams(usual, id));
  });

  it("is an ordinary serving for a person without a target", () => {
    const data = planning({
      targets: planning().targets.filter((t) => t.eaterId !== A2),
    });
    const plan = planMeal(data, nothing, at("onePot", "dinner"));
    expect(grams(plan, A2)).toEqual([538]); // 2150 g for 4
    expect(plan.boosters.filter((b) => b.eaterId === A2)).toEqual([]);
    expect(grams(plan, A1)[0]).toBeGreaterThan(600);
  });

  it("uses the target of that day, not a later one", () => {
    const data = planning();
    data.targets.push({
      eaterId: A1,
      from: addDays(DAY, 1),
      kcalMin: 1500,
      kcalTarget: 1600,
      kcalMax: 1700,
      proteinG: 80,
    });
    const today = planMeal(data, nothing, at("almostKnown", "dinner"));
    const tomorrow = planMeal(data, nothing, {
      ...at("almostKnown", "dinner"),
      date: addDays(DAY, 1),
    });
    expect(plate(tomorrow, A1).kcal).toBeLessThan(plate(today, A1).kcal * 0.8);
  });

  it("gets no side somebody at the table does not want these days", () => {
    const noDairy: Planning["reactions"] = [
      {
        eaterId: A1,
        reaction: "dislike",
        from: DAY,
        until: DAY,
        foodGroup: "dairy",
      },
    ];
    const sides = (reactions: Planning["reactions"]) =>
      planMeal(
        planning({ reactions }),
        nothing,
        at("almostKnown", "dinner"),
      ).boosters.map((b) => b.productId);
    expect(sides([])).toContain(IDS.cream);
    expect(sides(noDairy)).not.toContain(IDS.cream);
    expect(sides(noDairy)).not.toContain(IDS.milk);
  });
});

describe("food without nutrition never blocks a plan and never makes odd portions", () => {
  it("a dish with no nutrition at all: one ordinary serving each, nothing on top", () => {
    for (const recipe of Object.values(RECIPES)) {
      const mystery = dish(recipe, ALL_FOODS);
      const plan = planMeal(planning({ dishes: [mystery] }), nothing, {
        newId: nextId(),
        date: DAY,
        slot: "dinner",
        recipeId: mystery.recipe.id,
        meal: null,
      });
      expect(plan.boosters).toEqual([]);
      expect(grams(plan, A1)).toEqual(grams(plan, TEEN));
      for (const part of plan.components)
        expect(part.batchFactor).toBeCloseTo(3 / recipe.servings, 1);
    }
  });

  it("a pot whose meat has no nutrition is not blown up to make up for it", () => {
    const mystery = dish(RECIPES.onePot, ["meat", "pulses"]);
    const plan = planMeal(planning({ dishes: [mystery] }), nothing, {
      ...at("onePot", "dinner"),
      recipeId: mystery.recipe.id,
    });
    expect(grams(plan, A1)).toEqual([538]);
  });

  it("a few leaves do not count: the dish is still sized by person", () => {
    const plan = planMeal(planning(), nothing, at("almostKnown", "dinner"));
    expect(plan.components[0]?.missingCount).toBe(1);
    expect(grams(plan, A1)[0]).not.toBe(grams(plan, A2)[0]);
  });

  it("one part without nutrition: the other parts are still sized by person", () => {
    const partly = dish(RECIPES.threeParts, [
      "juicy",
      "green",
      "cheese",
      "oil",
    ]);
    const plan = planMeal(planning({ dishes: [partly] }), nothing, {
      ...at("threeParts", "dinner"),
      recipeId: partly.recipe.id,
    });
    expect(grams(plan, A1)[1]).not.toBe(grams(plan, A2)[1]);
  });

  it("no number the database gets is ever NaN or infinite, whatever is missing", () => {
    // Each round forgets the nutrition of some foods, breaks some weights and leaves out some targets.
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let round = 0; round < 400; round++) {
      const dishes = Object.values(RECIPES).map((recipe) => {
        const one = dish(
          recipe,
          ALL_FOODS.filter(() => random() < 0.4),
        );
        for (const part of one.recipe.parts) {
          if (random() < 0.1) part.cookedG = 0;
          if (random() < 0.05) part.cookedG = Number.NaN;
          if (random() < 0.05) part.totals.proteinG = 0;
        }
        if (random() < 0.2) one.candidate.kcal = 0;
        return one;
      });
      const data = planning({
        dishes,
        targets: planning().targets.filter(() => random() < 0.8),
        sides: planning().sides.filter(() => random() < 0.7),
      });
      const made = planOpen(data, nothing, everyMeal(2), [], nextId);
      expect(made.length).toBeGreaterThan(0);
      for (const plan of made) {
        Shape.parse(plan);
        const numbers = JSON.stringify(plan, (_, value: unknown) => {
          if (typeof value === "number" && !Number.isFinite(value))
            throw new Error("not a number");
          return value;
        });
        expect(numbers).not.toContain("null,null");
        for (const portion of plan.portions)
          expect(portion.grams).toBeLessThanOrEqual(1000);
      }
    }
  });

  it("the shape itself refuses NaN, Infinity and nothing cooked", () => {
    const plan = planMeal(planning(), nothing, at("onePot", "dinner"));
    const [part] = plan.components;
    for (const broken of [Number.NaN, Number.POSITIVE_INFINITY, -1])
      for (const key of ["kcal", "proteinG", "cookedG", "batchFactor"] as const)
        expect(
          Shape.safeParse({ ...plan, components: [{ ...part, [key]: broken }] })
            .success,
        ).toBe(false);
    expect(
      Shape.safeParse({ ...plan, components: [{ ...part, cookedG: 0 }] })
        .success,
    ).toBe(false);
  });
});

describe("a recipe part", () => {
  const row = {
    recipeComponentId: nextId(),
    name: "Eggs",
    role: "protein" as const,
    rawG: 400,
    cookedG: 400,
    cookedGMeasured: false,
    totals: { kcal: 572, proteinG: 50, carbsG: 3, fatG: 38, fiberG: 0 },
    fiberPartial: false,
    missingCount: 0,
  };
  const eggs = { grams: 400, quantity: 8, unit: "piece", hasNutrition: true };
  const butter = { grams: 20, quantity: 20, unit: "g", hasNutrition: true };

  it("is served in whole pieces when everybody gets at least one", () => {
    expect(toPart(row, [eggs, butter], 3).pieceG).toBe(50);
    expect(toPart(row, [{ ...eggs, quantity: 2 }], 3).pieceG).toBeNull();
    expect(toPart(row, [{ ...eggs, unit: "g" }], 3).pieceG).toBeNull();
    const potatoes = { ...eggs, grams: 300 };
    expect(toPart(row, [eggs, potatoes], 3).pieceG).toBeNull(); // two foods: nobody can count pieces
  });

  it("falls back to the raw weight when the cooked one is missing or impossible", () => {
    expect(toPart({ ...row, cookedG: null }, [eggs], 3).cookedG).toBe(400);
    expect(toPart({ ...row, cookedG: 4 }, [eggs], 3).cookedG).toBe(400);
  });

  it("keeps whole eggs on every plate", () => {
    const plan = planMeal(planning(), nothing, at("pieces", "breakfast"));
    const part = plan.components.find((c) => c.name === "Pieces");
    for (const portion of plan.portions.filter(
      (p) => p.position === part?.position,
    ))
      expect(portion.grams % 50).toBe(0);
  });
});

describe("somebody comes back to the table", () => {
  const three = stored(
    planMeal(planning(), nothing, at("threeParts", "dinner")),
  );
  const without = (who: string) => stored(leaveMeal(three.plan, who, null));

  it("leaves and comes back: exactly the meal from before", () => {
    const back = joinMeal(planning(), nothing, without(A2), A2);
    expect(cooked(back)).toEqual(cooked(three.plan));
    expect(served(back)).toEqual(served(three.plan));
    expect(grams(back, A2)).toEqual(grams(three.plan, A2));
    for (const [i, part] of back.components.entries())
      expect(part.batchFactor).toBeCloseTo(
        three.plan.components[i]?.batchFactor ?? 0,
        6,
      );
  });

  it("does not touch the other plates, not even one that was changed by hand", () => {
    const meal = without(A2);
    const mine = meal.plan.portions.find((p) => p.eaterId === A1);
    if (!mine) throw new Error("no plate");
    mine.grams = 111;
    mine.isLocked = true;
    const back = joinMeal(planning(), nothing, meal, A2);
    expect(back.portions).toContainEqual(mine);
    expect(grams(back, TEEN)).toEqual(grams(meal.plan, TEEN));
  });

  it("takes from the pot what is left over in it, once it was weighed", () => {
    const meal = without(A2);
    const [part] = meal.plan.components;
    if (!part) throw new Error("no part");
    part.cookedGMeasured = true;
    part.cookedG += 10_000;
    const back = joinMeal(planning(), nothing, meal, A2);
    expect(back.components[0]?.cookedG).toBe(part.cookedG);
    expect(back.components[1]?.cookedG).toBeGreaterThan(
      meal.plan.components[1]?.cookedG ?? 0,
    );
  });

  it("brings a canceled dinner back for one person only", () => {
    const canceled = stored(
      {
        ...three.plan,
        portions: [],
        boosters: [],
        eaters: three.plan.eaters.map((e) => ({
          ...e,
          status: "away" as const,
        })),
      },
      { status: "cancelled" },
    );
    const back = joinMeal(planning(), nothing, canceled, A1);
    expect(back.expected?.status).toBe("cancelled");
    expect(back.eaters.filter((e) => e.status === "eating")).toHaveLength(1);
    expect(served(back)).toEqual(cooked(back));
    expect(cooked(back)[0]).toBeLessThan(cooked(three.plan)[0] ?? 0);
  });
});

describe("choosing another dish", () => {
  const dinner = stored(
    planMeal(planning(), nothing, at("threeParts", "dinner")),
  );

  it("offers dishes for that meal only, best first, and repeats only when nothing else is left", () => {
    const names = suggestions(
      planning(),
      { ...nothing, meals: [dinner] },
      { date: DAY, slot: "dinner", meal: dinner },
    ).map((d) => d.recipe.title);
    expect(names).toHaveLength(4);
    expect(names).not.toContain(DISHES.pieces.recipe.title);
    const other = stored(
      planMeal(planning(), nothing, {
        ...at("onePot", "dinner"),
        date: addDays(DAY, 2),
      }),
    );
    const again = suggestions(
      planning(),
      { ...nothing, meals: [dinner, other] },
      { date: DAY, slot: "dinner", meal: dinner },
    ).map((d) => d.recipe.title);
    expect(again.at(-1)).toBe(DISHES.onePot.recipe.title);
  });

  it("keeps the id, says what was on the screen, and keeps absent people absent", () => {
    const meal = stored({
      ...dinner.plan,
      eaters: dinner.plan.eaters.map((e) =>
        e.eaterId === TEEN ? { ...e, status: "away" as const } : e,
      ),
    });
    const plan = planMeal(
      planning(),
      { eaters, meals: [meal] },
      { ...at("onePot", "dinner"), meal },
    );
    expect(plan.id).toBe(meal.plan.id);
    expect(plan.expected).toEqual({
      recipeId: meal.plan.recipeId,
      title: meal.plan.title,
      date: DAY,
      slot: "dinner",
      status: "planned",
      eating: [A1, A2],
    });
    expect(plan.portions.some((p) => p.eaterId === TEEN)).toBe(false);
  });

  it("brings everybody back who usually eats at home, after everybody was out", () => {
    const out = stored(
      {
        ...dinner.plan,
        eaters: dinner.plan.eaters.map((e) => ({
          ...e,
          status: "away" as const,
        })),
      },
      { status: "cancelled" },
    );
    const plan = planMeal(
      planning(),
      { eaters, meals: [out] },
      { ...at("onePot", "dinner"), meal: out },
    );
    expect(plan.eaters.every((e) => e.status === "eating")).toBe(true);
    expect(plan.expected?.status).toBe("cancelled");
  });

  it("is for everyone where everybody usually eats elsewhere: somebody wants to cook after all", () => {
    const usual = eaters.map((eater) => ({
      eaterId: eater.id,
      weekday: 1,
      slot: "dinner" as const,
      from: "2026-01-01",
      isAway: true,
      estimate: null,
    }));
    const plan = planMeal(planning({ usual }), nothing, at("onePot", "dinner"));
    expect(plan.eaters.every((e) => e.status === "eating")).toBe(true);
  });

  it("can be nothing at all: everybody eats out, or a dish without a recipe", () => {
    const at = {
      newId: nextId(),
      date: DAY,
      slot: "dinner" as const,
      meal: null,
    };
    const out = planWithoutRecipe(planning(), eaters, {
      ...at,
      title: "Eating out",
    });
    expect(out.eaters.every((e) => e.status === "away")).toBe(true);
    const pizza = planWithoutRecipe(planning(), eaters, {
      ...at,
      title: "Pizza",
    });
    expect(pizza.eaters.every((e) => e.status === "eating")).toBe(true);
    expect(pizza.components).toEqual([]);
  });

  it("finds saved recipes by any part of the name, in any order, without accents", () => {
    const accented = { ...dish(RECIPES.light), shortTitle: "Żółta papryka" };
    const data = planning({ dishes: [...Object.values(DISHES), accented] });
    const titles = (text: string) =>
      findDishes(data, text).map((d) => d.shortTitle ?? d.recipe.title);
    expect(titles("delta pot")).toEqual([DISHES.onePot.recipe.title]);
    expect(titles("beta alph")).toEqual([DISHES.threeParts.recipe.title]);
    expect(titles("papryka zolta")).toEqual(["Żółta papryka"]);
    expect(titles("tacos")).toEqual([]);
    const archived = { ...dish(RECIPES.light), isArchived: true };
    expect(findDishes(planning({ dishes: [archived] }), "zeta")).toEqual([]);
  });
});
