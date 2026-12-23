import { randomUUID } from "node:crypto";
import { SLOTS, type Slot } from "@/domain/drafts";
import { mealJson, seenJson } from "@/domain/rpc";
import { readHousehold } from "@/features/household/read-household";
import {
  addMeals,
  type Change,
  cancelForAll,
  join,
  leave,
  notForAWhile,
  recordEaten,
  replaceDish,
} from "@/features/meals/changes";
import { type Ate, howOf } from "@/features/meals/eaten";
import { loadOne } from "@/features/meals/load-meals";
import { loadDaySlots, loadKnowledge } from "@/features/meals/load-planning";
import { MEAL_COLUMNS, type Meal, seen, toMeal } from "@/features/meals/meal";
import {
  joinMeal,
  type Planning,
  planMeal,
  planOpen,
  sizedMeal,
} from "@/features/meals/planner";
import { addDays, type IsoDate, planDates, todayIn } from "@/lib/dates";
import type { Eater } from "@/lib/household";
import { type Client, signIn } from "../tests/support/local";
import { expect, signedInTest } from "./test";

const test = signedInTest("meals");
const PAST = 4;
const COMING = 3;

let db: Client;
let today: IsoDate;
let eaters: Eater[];
let planning: Planning;
const day = (n: number) => addDays(today, n);
const one = <T>(value: T | undefined | null): T => {
  if (value === undefined || value === null) throw new Error("not there");
  return value;
};

/** The same week before every test: 4 past days, today and 3 coming days, planned by the app's own planner. */
test.beforeEach(async ({ context }) => {
  await context.pages(); // the household is filled first
  db = (await signIn("meals")).client;
  const household = await readHousehold(db);
  today = todayIn(household.timezone);
  eaters = household.eaters;
  for (const table of [
    "intake_meals",
    "planned_meals",
    "reactions",
    "shopping_lists",
    "usual_meals",
  ] as const)
    await db
      .from(table)
      .delete()
      .not("household_id", "is", null)
      .throwOnError();
  await db.from("recipes").delete().like("title", "Test: %").throwOnError();
  // The sample targets start today. Here they hold for the days before, too.
  await db
    .from("eater_targets")
    .update({ effective_from: day(-60) })
    .gt("effective_from", day(-60))
    .throwOnError();
  planning = await know();
  const open = planDates(day(-PAST), PAST + 1 + COMING).flatMap((date) =>
    SLOTS.map((slot) => ({ date, slot })),
  );
  const meals = planOpen(planning, situation([]), open);
  expect(meals).toHaveLength(open.length);
  await db.rpc("save_plan", { p_meals: meals.map(mealJson) }).throwOnError();
  await db.rpc("settle_past_meals").throwOnError();
});

const know = async () => ({
  ...(await loadKnowledge(db, today)),
  daySlots: await loadDaySlots(db, day(-PAST), day(COMING)),
});
const situation = (meals: Meal[]) => ({
  eaters,
  cooldownDays: 14,
  meals,
});
async function allMeals(): Promise<Meal[]> {
  const { data } = await db
    .from("planned_meals")
    .select(MEAL_COLUMNS)
    .order("date")
    .order("slot")
    .throwOnError();
  return data.map(toMeal);
}
async function mealOn(date: IsoDate, slot: Slot = "dinner"): Promise<Meal> {
  const all = await allMeals();
  return one(all.find((m) => m.plan.date === date && m.plan.slot === slot));
}
/** Every step twice, as after a lost answer. */
const run = async (change: Change) => {
  for (const step of change.steps) {
    await step(db);
    await step(db);
  }
};

test.describe("every change can be taken back, to the gram", () => {
  const sorted = <T>(rows: T[]) =>
    rows
      .map((row) => JSON.stringify(row))
      .sort()
      .map((row): unknown => JSON.parse(row));
  /** One meal in a form that does not depend on row order or on new row ids. */
  const plain = ({ plan, status, records }: Meal) => ({
    plan: {
      ...plan,
      eaters: sorted(plan.eaters),
      portions: sorted(plan.portions),
      boosters: sorted(plan.boosters),
    },
    status,
    records: sorted(records),
  });
  /** Everything a change can touch. */
  async function everything() {
    const [stock, shopping, reactions, numbers] = await Promise.all([
      // How much is surely there. Where nobody counted, "half a pack" may turn into the same number of grams.
      db
        .from("stock_amounts")
        .select("product_id, location, est_g, low_g, high_g")
        .throwOnError(),
      db
        .from("shopping_items")
        .select("product_id, label, need_g, state, checked_at")
        .throwOnError(),
      db.from("reactions").select("eater_id, recipe_id").throwOnError(),
      loadDaySlots(db, day(-PAST), day(COMING)),
    ]);
    return {
      meals: (await allMeals()).map(plain),
      stock: sorted(stock.data),
      shopping: sorted(shopping.data),
      reactions: sorted(reactions.data),
      numbers: sorted(numbers),
    };
  }
  /** The numbers of the screen and of the database, apart from the last decimals. What each record says is compared in words. */
  const roughly = (meal: Meal) => ({
    ...plain({
      ...meal,
      records: [],
      plan: {
        ...meal.plan,
        components: meal.plan.components.map(
          ({ cookedG, batchFactor, ...part }) => ({
            ...part,
            cookedG: Math.round(cookedG),
            batchFactor: Math.round(batchFactor * 100),
            kcal: Math.round(part.kcal),
            proteinG: Math.round(part.proteinG),
            carbsG: Math.round(part.carbsG),
            fatG: Math.round(part.fatG),
            fiberG: Math.round(part.fiberG),
          }),
        ),
      },
    }),
    said: eaters.map(({ id }) => howOf(meal, id)),
  });
  /** Does it and takes it back. The screen must show at once what the database will hold. */
  async function thereAndBack(change: Change, id?: string) {
    const before = await everything();
    const screen = change.show(await allMeals());
    await run(change);
    const after = await everything();
    expect(after).not.toEqual(before);
    if (id) {
      const shown = one(screen.find((m) => m.plan.id === id));
      const { data } = await db
        .from("planned_meals")
        .select(MEAL_COLUMNS)
        .eq("id", id)
        .single()
        .throwOnError();
      expect(roughly(shown)).toEqual(roughly(toMeal(data)));
    }
    await run(one(change.undo)());
    expect(await everything()).toEqual(before);
    return after;
  }
  const otherDish = (meal: Meal, all: Meal[]) =>
    planMeal(planning, situation(all), {
      newId: randomUUID(),
      date: meal.plan.date,
      slot: meal.plan.slot,
      recipeId: one(
        planning.dishes.find(
          (d) =>
            d.recipe.id !== meal.plan.recipeId &&
            d.candidate.slots.includes(meal.plan.slot),
        ),
      ).recipe.id,
      meal,
    });
  const look = { shortTitle: null, minutes: 30 };
  const ids = () => eaters.map((e) => e.id);

  test.beforeEach(async () => {
    await db
      .rpc("create_shopping_list", { p_dates: planDates(today, COMING + 1) })
      .throwOnError();
  });

  test("another dish, also for a past day", async () => {
    for (const date of [day(1), day(-1)]) {
      const meal = await mealOn(date);
      const all = await allMeals();
      const plan = otherDish(meal, all);
      await thereAndBack(replaceDish(meal, plan, look, all, ""), meal.plan.id);
    }
  });

  test("another dish for a dinner whose leftovers are the next lunch, and for that lunch", async () => {
    const dinner = await mealOn(day(1));
    const lunch = await mealOn(day(2), "lunch");
    // The lunch eats the same dish; the dinner is cooked for both.
    const same = planMeal(planning, situation([]), {
      newId: "",
      date: day(2),
      slot: "lunch",
      recipeId: one(dinner.plan.recipeId),
      meal: lunch,
    });
    const bigger = {
      ...dinner.plan,
      expected: seen(dinner),
      extraServings: 3,
      components: dinner.plan.components.map((part) => {
        const more = one(
          same.components.find((c) => c.position === part.position),
        ).cookedG;
        return {
          ...part,
          cookedG: part.cookedG + more,
          batchFactor:
            (part.batchFactor * (part.cookedG + more)) / part.cookedG,
        };
      }),
    };
    const { data } = await db
      .rpc("save_plan", {
        p_meals: [bigger, { ...same, leftoverOf: dinner.plan.id }].map(
          mealJson,
        ),
      })
      .throwOnError();
    expect(data).toBe("saved");
    for (const id of [dinner.plan.id, lunch.plan.id]) {
      const linked = (await loadOne(db, id)).meals;
      expect(linked).toHaveLength(2);
      const meal = one(linked.find((m) => m.plan.id === id));
      await thereAndBack(
        replaceDish(meal, otherDish(meal, linked), look, linked, ""),
        id,
      );
      await thereAndBack(cancelForAll(meal, linked, ""), id);
    }
  });

  test("everybody eats out, and a canceled dinner comes back", async () => {
    const meal = await mealOn(day(1));
    await thereAndBack(cancelForAll(meal, [meal], ""), meal.plan.id);
    await run(cancelForAll(meal, [meal], ""));
    const canceled = await mealOn(day(1));
    expect(canceled.status).toBe("cancelled");
    const plan = otherDish(canceled, []);
    await thereAndBack(
      replaceDish(canceled, plan, look, [canceled], ""),
      canceled.plan.id,
    );
    const back = joinMeal(
      planning,
      situation([canceled]),
      canceled,
      one(ids()[0]),
    );
    await thereAndBack(
      join(canceled, one(ids()[0]), back, [canceled], ""),
      canceled.plan.id,
    );
  });

  test("one person leaves and comes back, one after the other until nobody is left", async () => {
    for (const [i, id] of ids().entries()) {
      const meal = await mealOn(day(1));
      const guess = sizedMeal(planning, id, day(1), "dinner", "normal", "Out");
      const change = leave(meal, id, guess, [meal], "");
      await thereAndBack(change, meal.plan.id);
      await run(change);
      const now = await mealOn(day(1));
      expect(now.status).toBe(i === 2 ? "cancelled" : "planned");
      const back = joinMeal(planning, situation([now]), now, id);
      await thereAndBack(join(now, id, back, [now], ""), now.plan.id);
    }
  });

  test("new days", async () => {
    const open = SLOTS.map((slot) => ({ date: day(COMING + 1), slot }));
    const plans = planOpen(planning, situation(await allMeals()), open);
    await thereAndBack(
      addMeals(
        plans.map((plan) => ({ plan, look })),
        "",
      ),
    );
  });

  test("less, more, nothing, something else, out", async () => {
    const id = one(ids()[2]);
    const guess = sizedMeal(planning, id, day(-1), "dinner", "big", "Else");
    const all: Ate[] = [
      { how: "less" },
      { how: "more" },
      { how: "nothing" },
      { how: "other", title: "Something typed", guess },
      { how: "other", title: "No numbers", guess: null },
    ];
    for (const date of [day(-1), today])
      for (const ate of all) {
        const meal = await mealOn(date);
        await thereAndBack(recordEaten(meal, id, ate, ""), meal.plan.id);
      }
    // From one record to the next, and back to as planned.
    for (const ate of [...all, ...all.slice(0, 1)]) {
      await run(recordEaten(await mealOn(day(-1)), id, ate, ""));
      const meal = await mealOn(day(-1));
      expect(howOf(meal, id)).toEqual(ate);
      await thereAndBack(
        recordEaten(meal, id, { how: "planned" }, ""),
        meal.plan.id,
      );
      for (const next of all)
        if (next.how !== ate.how)
          await thereAndBack(recordEaten(meal, id, next, ""), meal.plan.id);
    }
  });

  test("somebody who was out: nothing, something else, and no word after all", async () => {
    const id = one(ids()[1]);
    const usual = sizedMeal(planning, id, day(-1), "dinner", "normal", "Out");
    await run(leave(await mealOn(day(-1)), id, usual, [], ""));
    const all: Ate[] = [
      { how: "nothing" },
      { how: "other", title: "Something typed", guess: usual },
    ];
    for (const ate of all) {
      const meal = await mealOn(day(-1));
      await thereAndBack(recordEaten(meal, id, ate, ""), meal.plan.id);
      await run(recordEaten(meal, id, ate, ""));
      const said = await mealOn(day(-1));
      expect(howOf(said, id)).toEqual(ate);
      await thereAndBack(
        recordEaten(said, id, { how: "out" }, ""),
        said.plan.id,
      );
    }
  });

  test("two leave: the last one keeps every part of the dinner", async () => {
    const plates = async (id: string) =>
      (await mealOn(day(1))).plan.portions
        .filter((p) => p.eaterId === id)
        .map((p) => p.grams);
    for (const stays of ids()) {
      const before = await plates(stays);
      expect(before.length).toBeGreaterThan(0);
      const meal = await mealOn(day(1));
      const changes: Change[] = [];
      for (const id of ids())
        if (id !== stays) {
          const now = await mealOn(day(1));
          changes.unshift(leave(now, id, null, [now], ""));
          await run(one(changes[0]));
        }
      expect(await plates(stays)).toEqual(before);
      for (const change of changes) await run(one(change.undo)());
      expect(plain(await mealOn(day(1)))).toEqual(plain(meal));
    }
  });

  test("another dish after two people had said how much they ate", async () => {
    const [first, second, third] = ids();
    const say = async (id: string | undefined, ate: Ate) =>
      run(recordEaten(await mealOn(day(-1)), one(id), ate, ""));
    await say(first, { how: "less" });
    await say(second, { how: "more" });
    await say(third, { how: "nothing" });
    const meal = await mealOn(day(-1));
    expect(meal.status).toBe("cooked");
    const after = await thereAndBack(
      replaceDish(meal, otherDish(meal, []), look, [meal], ""),
      meal.plan.id,
    );
    // What was said about the old dish is gone; who ate nothing still ate nothing.
    const now = one(after.meals.find((m) => m.plan.id === meal.plan.id));
    expect(now.records).toHaveLength(1);
  });

  test("who ate it, after others had said how much they had", async () => {
    const [first, second, third] = ids().map((id) => one(id));
    const say = async (id: string, ate: Ate) =>
      run(recordEaten(await mealOn(day(-1)), id, ate, ""));
    await say(one(second), { how: "less" });
    await say(one(third), { how: "nothing" });
    // Out and back in, with and without a record of their own.
    for (const own of [null, "more", "nothing"] as const) {
      if (own) await say(one(first), { how: own });
      const meal = await mealOn(day(-1));
      const out = leave(meal, one(first), null, [meal], "");
      await thereAndBack(out, meal.plan.id);
      await run(out);
      const away = await mealOn(day(-1));
      expect(howOf(away, one(second))).toEqual({ how: "less" });
      const plan = joinMeal(planning, situation([away]), away, one(first));
      const back = join(away, one(first), plan, [away], "");
      await thereAndBack(back, meal.plan.id);
      await run(back);
      const again = await mealOn(day(-1));
      expect(howOf(again, one(first))).toBeNull();
      expect(howOf(again, one(second))).toEqual({ how: "less" });
      expect(howOf(again, one(third))).toEqual({ how: "nothing" });
    }
    const meal = await mealOn(day(-1));
    await thereAndBack(cancelForAll(meal, [meal], ""), meal.plan.id);
  });

  test("not for a while", async () => {
    const meal = await mealOn(day(1));
    await thereAndBack(
      notForAWhile(
        {
          id: randomUUID(),
          eaterId: one(ids()[0]),
          recipeId: one(meal.plan.recipeId),
          from: today,
          until: addDays(today, 30),
        },
        "",
      ),
    );
  });

  test("nothing is written when the other phone was faster", async () => {
    const old = await mealOn(day(1));
    await run(replaceDish(old, otherDish(old, []), look, [old], ""));
    const before = await everything();
    const id = one(ids()[0]);
    const third = one(
      planning.dishes.find(
        (d) =>
          d.candidate.slots.includes("dinner") &&
          d.recipe.id !== old.plan.recipeId &&
          d.recipe.id !== otherDish(old, []).recipeId,
      ),
    );
    const plan = planMeal(planning, situation([]), {
      newId: "",
      date: day(1),
      slot: "dinner",
      recipeId: third.recipe.id,
      meal: old,
    });
    for (const change of [
      replaceDish(old, plan, look, [old], ""),
      cancelForAll(old, [old], ""),
      leave(old, id, null, [old], ""),
      join(old, id, { ...old.plan, expected: seen(old) }, [old], ""),
      recordEaten(old, id, { how: "less" }, ""),
      one(cancelForAll(old, [old], "").undo)(),
      one(addMeals([{ plan: old.plan, look }], "").undo)(),
      addMeals(
        [{ plan: { ...plan, id: randomUUID(), expected: null }, look }],
        "",
      ),
    ]) {
      await expect(run(change)).rejects.toThrow(
        "This meal was just changed on the other phone.",
      );
      expect(await everything()).toEqual(before);
    }
    expect(seenJson(seen(old))).toBeTruthy();
  });
});
