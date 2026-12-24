import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { SLOTS, type Slot } from "@/domain/drafts";
import { mealJson } from "@/domain/rpc";
import { readHousehold } from "@/features/household/read-household";
import {
  addMeals,
  type Change,
  cancelForAll,
  carryOut,
  join,
  leave,
  notForAWhile,
  recordEaten,
  replaceDish,
} from "@/features/meals/changes";
import { type Ate, howOf, isOut } from "@/features/meals/eaten";
import { loadOne } from "@/features/meals/load-meals";
import { loadDaySlots, loadKnowledge } from "@/features/meals/load-planning";
import {
  isEveryoneOut,
  MEAL_COLUMNS,
  type Meal,
  nameOf,
  tableSeen,
  toMeal,
} from "@/features/meals/meal";
import {
  joinMeal,
  type Planning,
  planMeal,
  planOpen,
  planWithoutRecipe,
  sizedMeal,
} from "@/features/meals/planner";
import { resized } from "@/features/meals/resize";
import { resizePlannedMeals } from "@/features/meals/resize-meals";
import {
  dayAndNumber,
  longDay,
  monthDay,
  shortDay,
} from "@/features/meals/words";
import { addDays, hourIn, type IsoDate, planDates, todayIn } from "@/lib/dates";
import type { Eater, Household } from "@/lib/household";
import type { Database } from "@/lib/supabase/database.types";
import { type Client, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

const test = signedInTest("meals");
const PAST = 4;
const COMING = 3;

let db: Client;
let household: Omit<Household, "userId">;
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
  household = await readHousehold(db);
  today = todayIn(household.timezone);
  eaters = household.eaters;
  for (const table of [
    "intake_meals",
    "planned_meals",
    "reactions",
    "shopping_lists",
    "usual_meals",
    "stock_uses",
    "stock_items",
  ] as const)
    await db
      .from(table)
      .delete()
      .not("household_id", "is", null)
      .throwOnError();
  await db.from("recipes").delete().like("title", "Test: %").throwOnError();
  await db.from("products").delete().like("name", "Test food %").throwOnError();
  // The same food at home every time: every other one was counted, of the rest there is a pack.
  const { data: foods } = await db
    .from("products")
    .select("id")
    .is("archived_at", null)
    .order("name")
    .limit(16)
    .throwOnError();
  await atHome(foods.map(({ id }, i) => ({ id, isCounted: i % 2 === 0 })));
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

/**
 * 5 kg of what was counted, long before the first meal. Of the rest there is one usual pack, a guess that is sure to the half, as the app
 * writes it; without a known pack nobody knows how much.
 */
const atHome = async (foods: { id: string; isCounted: boolean }[]) => {
  const { data } = await db
    .from("products")
    .select("id, pack_g")
    .in(
      "id",
      foods.map(({ id }) => id),
    )
    .throwOnError();
  const packs = new Map(data.map(({ id, pack_g }) => [id, pack_g]));
  await db
    .from("stock_items")
    .upsert(
      foods.map(({ id, isCounted }) => {
        const amount = isCounted ? 5000 : (packs.get(id) ?? null);
        return {
          product_id: id,
          location: "cupboard",
          amount,
          unit: amount ? "g" : null,
          is_rough: !isCounted,
          at_least_g: isCounted || !amount ? null : Math.round(amount * 5) / 10,
          counted_at: `${day(-20)}T12:00:00Z`,
        };
      }),
      { onConflict: "product_id,location" },
    )
    .throwOnError();
};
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
/** Every change twice, as after a lost answer. */
const run = async (change: Change) => {
  await carryOut(change, db);
  await carryOut(change, db);
};

test.describe("every change can be taken back, to the gram", () => {
  // Hundreds of writes, each sent twice.
  test.describe.configure({ timeout: 90_000 });
  const sorted = <T>(rows: T[]) =>
    rows
      .map((row) => JSON.stringify(row))
      .sort()
      .map((row): unknown => JSON.parse(row));
  /** One meal in a form that does not depend on row order, on new row ids or on which change wrote it. */
  const plain = ({ plan, status, records }: Meal) => ({
    plan: {
      ...plan,
      eaters: sorted(plan.eaters),
      portions: sorted(plan.portions),
      boosters: sorted(plan.boosters),
    },
    status,
    records: sorted(records.map((r) => ({ ...r, change: null }))),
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
      stock: stock.data.toSorted((a, b) =>
        `${a.product_id} ${a.location}`.localeCompare(
          `${b.product_id} ${b.location}`,
        ),
      ),
      shopping: sorted(shopping.data),
      reactions: sorted(reactions.data),
      numbers: sorted(numbers),
    };
  }
  /** The numbers of the screen and of the database; `about` allows for the decimals the database does not keep. What each record says is compared in words. */
  const compared = (
    meal: Meal,
    about: (n: number, digits: number) => unknown,
  ) => ({
    ...plain({
      ...meal,
      records: [],
      plan: {
        ...meal.plan,
        components: meal.plan.components.map((part) => ({
          ...part,
          cookedG: 0,
          batchFactor: 0,
          kcal: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          fiberG: 0,
        })),
      },
    }),
    parts: meal.plan.components.map((part) => ({
      cookedG: about(part.cookedG, 0),
      batchFactor: about(part.batchFactor, 2),
      kcal: about(part.kcal, 0),
      proteinG: about(part.proteinG, 0),
      carbsG: about(part.carbsG, 0),
      fatG: about(part.fatG, 0),
      fiberG: about(part.fiberG, 0),
    })),
    said: eaters.map(({ id }) => howOf(meal, id)),
  });
  /**
   * Food that went out and came back: the database keeps hundredths of a pack, and counts it as "roughly" from then on. What nobody counted
   * has no upper bound; of a pack that is only a guess, as much is sure as before.
   */
  const roughlyBack = (
    food: Awaited<ReturnType<typeof everything>>["stock"][number],
  ) => ({
    ...food,
    est_g: food.est_g === null ? null : expect.closeTo(food.est_g, -1),
    low_g:
      food.est_g !== null && food.low_g !== null && food.high_g === null
        ? expect.closeTo(food.low_g, -1)
        : expect.anything(),
    high_g: food.high_g === null ? null : expect.anything(),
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
      expect(compared(toMeal(data), (n) => n)).toEqual(
        compared(shown, (n, digits) => expect.closeTo(n, digits)),
      );
    }
    await run(one(change.undo)());
    const { stock, ...rest } = await everything();
    const { stock: stockBefore, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(stock).toEqual(stockBefore.map(roughlyBack));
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
            !d.isArchived &&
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
      expected: tableSeen(dinner),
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
      // One person leaves and comes back. At the lunch that also changes how much the dinner cooks.
      const who = one(ids()[0]);
      const out = leave(meal, who, null, linked, "");
      await thereAndBack(out, id);
      await run(out);
      const away = (await loadOne(db, id)).meals;
      const now = one(away.find((m) => m.plan.id === id));
      const back = joinMeal(planning, situation(await allMeals()), now, who);
      await thereAndBack(join(now, who, back, away, ""), id);
      await run(join(now, who, back, away, ""));
      // The pot is always as big as the plates of both meals.
      const both = (await loadOne(db, id)).meals.map((m) => m.plan);
      const source = one(both.find((plan) => plan.id === dinner.plan.id));
      for (const part of source.components)
        expect(part.cookedG).toBeCloseTo(
          both
            .flatMap((plan) => plan.portions)
            .filter((p) => p.position === part.position)
            .reduce((sum, p) => sum + p.grams, 0),
          0,
        );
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

  test("a past meal nobody planned: Undo also gives the food back that opening the app has taken for it", async () => {
    const planned = await mealOn(day(-1), "lunch");
    const { plan } = planned;
    const settle = () => db.rpc("settle_past_meals").throwOnError();
    // Removed as the app does it, so that its food is at home again.
    // It comes from the sample data, not from this phone, so the change says that the phone has seen it.
    const { undo } = addMeals([{ plan: { ...plan, id: plan.id }, look }], "");
    await carryOut({ ...one(undo)(), seen: [planned] }, db);
    const { data: parts } = await db
      .from("recipe_components")
      .select("recipe_ingredients (product_id)")
      .eq("recipe_id", one(plan.recipeId))
      .throwOnError();
    const foods = parts.flatMap((part) =>
      part.recipe_ingredients.map((i) => i.product_id),
    );
    await atHome([...new Set(foods)].map((id) => ({ id, isCounted: true })));
    await settle();
    await db.rpc("sync_shopping_list").throwOnError(); // the food was put there behind its back
    const before = await everything();
    expect(before.meals.some((m) => m.plan.id === plan.id)).toBe(false);
    const add = addMeals(
      [{ plan: { ...plan, id: randomUUID(), expected: null }, look }],
      "",
    );
    await run(add);
    await settle(); // the other phone opens the app
    const eaten = await everything();
    expect(eaten.meals).toHaveLength(before.meals.length + 1);
    expect(eaten.stock).not.toEqual(before.stock);
    await run(one(add.undo)());
    await settle();
    const { stock, ...rest } = await everything();
    const { stock: stockBefore, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(stock).toEqual(stockBefore.map(roughlyBack));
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

  test("nobody is brought back whom the other phone marked as out a moment ago", async () => {
    const old = await mealOn(day(1));
    const [first, second] = ids().map((id) => one(id));
    const swapped = replaceDish(old, otherDish(old, []), look, [old], "");
    await run(swapped);
    const mine = await mealOn(day(1));
    const theirs = leave(mine, one(second), null, [mine], "");
    await run(theirs);
    const before = await everything();
    for (const change of [
      one(swapped.undo)(),
      replaceDish(mine, { ...old.plan, expected: null }, look, [mine], ""),
      join(
        mine,
        one(first),
        { ...mine.plan, expected: tableSeen(mine) },
        [mine],
        "",
      ),
      one(addMeals([{ plan: mine.plan, look }], "").undo)(),
    ]) {
      await expect(run(change)).rejects.toThrow("This meal was just changed.");
      expect(await everything()).toEqual(before);
    }
    // Two people leaving at the same moment do not get in each other's way.
    await run(leave(mine, one(first), null, [mine], ""));
    const now = await mealOn(day(1));
    expect(now.plan.eaters.filter((e) => e.status === "eating")).toHaveLength(
      1,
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
          !d.isArchived &&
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
      join(old, id, { ...old.plan, expected: tableSeen(old) }, [old], ""),
      recordEaten(old, id, { how: "less" }, ""),
      one(cancelForAll(old, [old], "").undo)(),
      one(addMeals([{ plan: old.plan, look }], "").undo)(),
      addMeals(
        [{ plan: { ...plan, id: randomUUID(), expected: null }, look }],
        "",
      ),
    ]) {
      await expect(run(change)).rejects.toThrow("This meal was just changed.");
      expect(await everything()).toEqual(before);
    }
  });
});

test.describe("new portions for what is planned", () => {
  /** 300 kcal more for everybody, from this day on. */
  const more = async (from: IsoDate) => {
    const { data } = await db.from("eater_targets").select().throwOnError();
    await db
      .rpc("set_targets", {
        p_from: from,
        p: eaters.map(({ id }) => {
          const now = one(
            data
              .filter((t) => t.eater_id === id)
              .toSorted((a, b) =>
                b.effective_from.localeCompare(a.effective_from),
              )[0],
          );
          return {
            ...now,
            kcal_min: now.kcal_min + 300,
            kcal_target: now.kcal_target + 300,
            kcal_max: now.kcal_max && now.kcal_max + 300,
          };
        }),
      })
      .throwOnError();
  };
  let was: Database["public"]["Tables"]["eater_targets"]["Row"][] = [];
  test.beforeEach(async () => {
    was = (await db.from("eater_targets").select().throwOnError()).data;
    await db
      .rpc("create_shopping_list", { p_dates: planDates(today, COMING + 1) })
      .throwOnError();
  });
  test.afterEach(async () => {
    for (const { id } of eaters)
      await db.from("eater_targets").delete().eq("eater_id", id).throwOnError();
    await db.from("eater_targets").insert(was).throwOnError();
  });
  const kcal = (meals: Meal[], date: IsoDate) =>
    meals
      .filter((m) => m.plan.date === date)
      .flatMap((m) =>
        m.plan.portions.map(
          (p) =>
            (one(m.plan.components.find((c) => c.position === p.position))
              .kcal *
              p.grams) /
            100,
        ),
      )
      .reduce((sum, n) => sum + n, 0);
  const need = async () =>
    (
      await db.from("shopping_items").select("need_g").throwOnError()
    ).data.reduce((sum, item) => sum + (item.need_g ?? 0), 0);
  const resize = () => resizePlannedMeals(db, household, today);
  /** A coming meal whose plates grow. Some dishes are at their largest sensible portion already. */
  const growing = async () => {
    const meals = await allMeals();
    const plans = resized(await know(), situation(meals), { today, hour: 23 });
    const plan = one(plans.find((p) => p.date > today));
    return one(meals.find((m) => m.plan.id === plan.id));
  };

  test("the same targets change nothing; bigger ones count from their day, and the list follows", async () => {
    const before = await allMeals();
    await resize();
    expect(await allMeals()).toEqual(before);

    const needed = await need();
    await more(day(2));
    await resize();
    const after = await allMeals();
    for (const n of [-1, 0, 1])
      expect(kcal(after, day(n))).toBe(kcal(before, day(n)));
    for (const n of [2, 3])
      expect(kcal(after, day(n))).toBeGreaterThan(kcal(before, day(n)) + 300);
    expect(await need()).toBeGreaterThan(needed);
    const fixed = (meals: Meal[]) =>
      meals.map(({ plan }) => [
        plan.id,
        plan.recipeId,
        plan.boosters.map((b) => JSON.stringify(b)).toSorted(),
      ]);
    expect(fixed(after)).toEqual(fixed(before));
    await resize();
    expect(await allMeals()).toEqual(after);
  });

  test("the other phone marks somebody as out at the same moment: they stay out, everybody else gets the new portions", async () => {
    const who = one(eaters[2]).id;
    await more(today);
    const dinner = await growing();
    // Between reading the meals and saving them.
    const real = globalThis.fetch;
    let writes = 0;
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/rpc/resize_meals") && ++writes === 1)
        await run(leave(dinner, who, null, [dinner], ""));
      return real(input, init);
    };
    try {
      await resize();
    } finally {
      globalThis.fetch = real;
    }
    expect(writes).toBe(2);
    const now = await mealOn(dinner.plan.date, dinner.plan.slot);
    expect(isOut(now, who)).toBe(true);
    expect(now.plan.portions.some((p) => p.eaterId === who)).toBe(false);
    const other = one(eaters[0]).id;
    const plate = (meal: Meal) =>
      meal.plan.portions
        .filter((p) => p.eaterId === other)
        .reduce((sum, p) => sum + p.grams, 0);
    expect(plate(now)).toBeGreaterThan(plate(dinner));
  });

  test("asked for one recipe, only its meals change", async () => {
    const before = await allMeals();
    await more(today);
    const recipeId = one((await growing()).plan.recipeId);
    await resizePlannedMeals(db, household, today, { recipeId });
    const after = await allMeals();
    for (const [i, meal] of after.entries())
      if (meal.plan.recipeId !== recipeId || meal.plan.date < today)
        expect(meal).toEqual(before[i]);
    expect(after).not.toEqual(before);
  });
});

// ---- in the browser -------------------------------------------------------------------------------------------------

const HOME = "/";
const sheet = (page: Page) => page.getByRole("dialog");
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) =>
  toast(page).getByRole("button", { name: "Undo" }).click();
const dish = (page: Page, name: string): Locator =>
  sheet(page).getByRole("radio", { name });
const done = (page: Page) =>
  sheet(page).getByRole("button", { name: "Done" }).click();
/** Only what this screen shows: what a dish is made of stands in the rows of the days too, but only a laptop shows it there. */
const SEEN = { useInnerText: true };
const rowOf = (page: Page, date: IsoDate, slot: Slot) =>
  page.getByRole("button", { name: `${longDay(date)}, ${slot}:` });
const nameOfRecipe = (id: string | null) => {
  const found = one(planning.dishes.find((d) => d.recipe.id === id));
  return found.shortTitle ?? found.recipe.title;
};
/** The names of the rows, without the line about what is in them. */
const namesIn = (rows: Locator): Promise<string[]> =>
  rows.locator(".what").evaluateAll((all) =>
    all.map((what) =>
      [...what.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join(""),
    ),
  );
/** Another dish of the open sheet: the first one that is not chosen, and not `but`. */
async function otherName(page: Page, but?: string) {
  const free = sheet(page).getByRole("radio", { checked: false });
  await expect(free.nth(1)).toBeVisible();
  const names = await namesIn(free);
  return one(names.find((name) => name !== but));
}
/** Where everything in the open sheet stands: the top of each row, by its name and its foods. What is invisible has no place. */
async function places(page: Page, atLeast = 9) {
  await expect(sheet(page)).not.toHaveAttribute("data-starting-style"); // it still has to slide in
  const all = await sheet(page).evaluate(async (element) => {
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    const parts = element.querySelectorAll(
      "[role=radio], [role=checkbox], input",
    );
    return [...parts]
      .filter((part) => part.checkVisibility({ visibilityProperty: true }))
      .map((part): [string, number] => {
        const what = part.querySelector(".what");
        const words = what
          ? [...what.childNodes]
              .filter(
                (node) => !(node instanceof Element && node.matches(".note")),
              )
              .flatMap((node) => node.textContent || [])
              .join(": ")
          : (part.getAttribute("aria-label") ?? part.textContent ?? "");
        return [words, Math.round(part.getBoundingClientRect().top)];
      });
  });
  // Five dishes, "Eating out", the search and three names.
  expect(all.length).toBeGreaterThanOrEqual(atLeast);
  return all;
}
/** "3 to buy", from the first row to the last. */
const remarksIn = (page: Page) =>
  sheet(page).locator(".note:visible").allTextContents();
/** Today at this time at home, wherever this computer is. */
const todayAt = (hour: number, minute: number): Date => {
  const { timezone } = household;
  const noon = Date.parse(`${today}T12:00:00Z`);
  const starts = Array.from({ length: 49 }, (_, i) => noon + (i - 24) * 3.6e6);
  const start = one(
    starts.find((t) => {
      const at = new Date(t);
      return todayIn(timezone, at) === today && hourIn(timezone, at) === hour;
    }),
  );
  return new Date(start + minute * 60_000);
};
const SMALL = { width: 360, height: 640 };
/** On this phone and on a small one. */
async function looksRight(page: Page) {
  const size = one(page.viewportSize());
  await checkLook(page);
  await page.setViewportSize(SMALL);
  await checkLook(page);
  await page.setViewportSize(size);
}

const SLOT_NAMES = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
} as const;

test.describe("Meals", () => {
  test("shows tonight, the coming days and the way to the rest", async ({
    page,
  }) => {
    await page.goto(HOME);
    const dinner = await mealOn(today);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      nameOf(dinner),
    );
    await expect(page.getByRole("link", { name: "Cook" })).toHaveAttribute(
      "href",
      `/recipes/${dinner.plan.recipeId}`,
    );
    for (let n = 1; n <= COMING; n++)
      for (const slot of SLOTS)
        await expect(rowOf(page, day(n), slot)).toHaveText(
          `${SLOT_NAMES[slot]} ${nameOf(await mealOn(day(n), slot))}`,
          SEEN,
        );
    // Every day once, above its meals.
    for (let n = 1; n <= COMING; n++)
      await expect(
        page.locator("main").getByText(shortDay(day(n)), { exact: true }),
      ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Plan more days" }),
    ).toHaveText(`${shortDay(day(COMING + 1))}Plan more days`);
    for (const [name, href] of [
      ["Earlier meals", "/earlier"],
      ["Recipes", "/recipes"],
      ["Nutrition", "/nutrition"],
      ["Household", "/household"],
    ] as const)
      await expect(page.getByRole("link", { name })).toHaveAttribute(
        "href",
        href,
      );
    await looksRight(page);

    // The recipe comes first, and from there it goes to the plates, to the first step, or back.
    await page.getByRole("link", { name: "Cook" }).click();
    await expect(page.getByRole("link", { name: "Serve" })).toHaveAttribute(
      "href",
      `/plates/${dinner.plan.id}`,
    );
    await expect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  test("breakfast and lunch of today are there until 10 and 14, also while the page stays open", async ({
    page,
  }) => {
    const block = page.getByRole("region", { name: "Today" });
    const rows = block.getByRole("button");
    const [breakfast, lunch] = [
      nameOf(await mealOn(today, "breakfast")),
      nameOf(await mealOn(today, "lunch")),
    ];
    await page.clock.install({ time: todayAt(9, 58) });
    await page.goto(HOME);
    await expect(rows).toHaveText(
      [`Breakfast ${breakfast}`, `Lunch ${lunch}`],
      SEEN,
    );
    // Between tonight and tomorrow, and the dinner is not in it.
    await expect(page.locator("main section").nth(0)).toContainText("Tonight");
    await expect(page.locator("main section").nth(1)).toContainText("Today");
    await expect(block.getByText("Today", { exact: true })).toBeVisible();
    await expect(page.locator("main section").nth(2)).toContainText(
      shortDay(day(1)),
    );
    await looksRight(page);

    // Nobody touches the phone.
    await page.clock.pauseAt(todayAt(9, 59));
    await expect(rows).toHaveCount(2);
    await page.clock.runFor(61_000);
    await expect(rows).toHaveText([`Lunch ${lunch}`], SEEN);
    await looksRight(page);
    await page.clock.pauseAt(todayAt(13, 59));
    await expect(rows).toHaveText([`Lunch ${lunch}`], SEEN);
    await page.clock.runFor(61_000);
    await expect(block).toHaveCount(0);
    await expect(
      page.locator("main").getByText("Today").filter({ visible: true }),
    ).toHaveCount(0);
    await expect(page.locator("main h1")).toHaveText(
      nameOf(await mealOn(today)),
    );
    await looksRight(page);
  });

  for (const [hour, minute, count] of [
    [9, 59, 2],
    [10, 0, 1],
    [13, 59, 1],
    [14, 0, 0],
  ] as const)
    test(`opened at ${hour}:${String(minute).padStart(2, "0")}, ${count} of today's meals are ahead`, async ({
      page,
    }) => {
      await page.clock.setFixedTime(todayAt(hour, minute));
      await page.goto(HOME);
      await expect(rowOf(page, day(1), "dinner")).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Today" }).getByRole("button"),
      ).toHaveCount(count);
    });

  test("today's lunch can be changed, and planned if nobody did", async ({
    page,
  }) => {
    await page.clock.setFixedTime(todayAt(11, 30));
    await page.goto(HOME);
    const row = page.getByRole("button", { name: "Today, lunch:" });
    await row.click();
    await expect(sheet(page).getByRole("heading").first()).toHaveText(
      "Lunch today",
    );
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(toast(page)).toContainText(`${name} today`);
    expect(nameOf(await mealOn(today, "lunch"))).toBe(name);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(row).toContainText(name);

    await db
      .from("planned_meals")
      .delete()
      .eq("id", (await mealOn(today, "lunch")).plan.id)
      .throwOnError();
    await page.reload();
    await expect(row).toHaveText("Lunch Nothing planned", SEEN);
    await looksRight(page);
    await row.click();
    const next = await otherName(page);
    await dish(page, next).click();
    await expect(toast(page)).toContainText(next);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(row).toContainText(next);
    expect(nameOf(await mealOn(today, "lunch"))).toBe(next);
  });

  test("another dish: at once, with Undo and Not for a while", async ({
    page,
  }) => {
    await page.goto(HOME);
    const before = await mealOn(day(1));
    await rowOf(page, day(1), "dinner").click();
    await expect(dish(page, nameOf(before))).toBeChecked();
    await looksRight(page);

    // The one furthest from the first: nothing may move under the finger.
    await otherName(page);
    const old = await places(page);
    const said = await remarksIn(page);
    expect(said).toHaveLength(5);
    const name = one((await namesIn(sheet(page).getByRole("radio")))[4]);
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    await expect(toast(page)).toContainText(`${name} on ${longDay(day(1))}`);
    const after = await mealOn(day(1));
    expect(nameOfRecipe(after.plan.recipeId)).toBe(name);
    expect(after.plan.portions.length).toBeGreaterThan(0);
    await looksRight(page);
    expect(await places(page)).toEqual(old);
    expect(await remarksIn(page)).toEqual(said.slice(1));

    const aside = sheet(page).getByText("Not for a while", { exact: true });
    await aside.click();
    await expect(toast(page)).toContainText(
      `${nameOf(before)}: not until ${monthDay(day(30))}`,
    );
    await expect(aside).toHaveCount(0);
    await expect(sheet(page).getByText("not for a while")).toBeVisible();
    expect(await places(page)).toEqual(old);
    const { data } = await db
      .from("reactions")
      .select("recipe_id, from_date, until_date")
      .throwOnError();
    expect(data).toEqual([
      {
        recipe_id: before.plan.recipeId,
        from_date: today,
        until_date: day(30),
      },
    ]);
    await undo(page);
    await expect(aside).toBeVisible();

    await dish(page, nameOf(before)).click();
    await expect(toast(page)).toContainText(nameOf(before));
    await expect(dish(page, nameOf(before))).toBeChecked();
    expect(await places(page)).toEqual(old);
    await undo(page);
    await expect(dish(page, name)).toBeChecked();
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(rowOf(page, day(1), "dinner")).toHaveText(
      `Dinner ${name}`,
      SEEN,
    );
  });

  test("the dishes wait until it is known what is at home, and then no row moves, also with long names", async ({
    page,
  }) => {
    await page.setViewportSize(SMALL);
    await page.route("**/rest/v1/*?*short_title*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /"short_title":\s*"([^"]*)"/g,
        '"short_title":"$1 with greens"',
      );
      await route.fulfill({ response, body });
    });
    const { data: foods } = await db
      .from("products")
      .select("id")
      .throwOnError();
    const free = Promise.withResolvers<void>();
    await run(leave(await mealOn(today), one(eaters[2]).id, null, [], ""));
    // The planner reads the stock too, with other columns.
    const isRemark = ({ pathname, search }: URL) =>
      pathname.endsWith("/stock_amounts") && search.includes("is_low");
    let isLeft = true;
    await page.route(isRemark, async (route) => {
      await free.promise;
      const json = foods.map(({ id }) => ({
        product_id: id,
        est_g: 1_000_000,
        low_g: 1_000_000,
        high_g: 1_000_000,
        is_low: false,
        is_stale: false,
      }));
      await route.fulfill({ json: isLeft ? json : [] });
    });
    await page.goto(HOME);
    const [made, cook] = [
      page.locator("main h1 + p"),
      page.locator("main .main"),
    ];
    const box = async (part: Locator) => one(await part.boundingBox());
    /** From the line about the foods down to Cook, however far the page is scrolled. */
    const between = async () => (await box(cook)).y - (await box(made)).y;
    await expect(cook).toHaveText("Cook");
    await expect(made).toHaveText("");
    const early = { room: (await box(made)).height, to: await between() };
    expect(early.room).toBeGreaterThan(20); // one line
    await rowOf(page, day(1), "dinner").click();
    await expect(dish(page, "Eating out")).toBeVisible();
    await page.waitForTimeout(1000);
    // Only the dish of that day, and "Eating out".
    await expect(sheet(page).getByRole("radio")).toHaveCount(2);
    free.resolve();
    await otherName(page);
    const old = await places(page);
    const said = await remarksIn(page);
    expect(said).toEqual(Array(5).fill("all at home"));
    // Cook stands where it stood, unless the foods need a second line.
    await expect(made).not.toHaveText("");
    const more = (await box(made)).height - early.room;
    expect(more % 20).toBe(0);
    expect(await between()).toBe(early.to + more);
    await expect(page.locator("main p").nth(1)).toContainText("all at home");

    // Somebody else uses everything up: what the open sheet says stays as it was.
    isLeft = false;
    const again = page.waitForResponse((r) => isRemark(new URL(r.url())));
    await db
      .from("stock_items")
      .delete()
      .not("household_id", "is", null)
      .throwOnError();
    await again;
    await expect(page.locator("main p").nth(1)).toContainText("to buy");
    expect(await places(page)).toEqual(old);
    expect(await remarksIn(page)).toEqual(said);

    const name = await otherName(page);
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    const aside = sheet(page).getByText("Not for a while", { exact: true });
    await expect(aside).toBeVisible();
    expect(await places(page)).toEqual(old);
    expect(await remarksIn(page)).toEqual(said.slice(1));
    const cut = await sheet(page)
      .locator(".what")
      .evaluateAll((all) =>
        all
          .filter((e) => e.scrollWidth > e.clientWidth)
          .map((e) => e.textContent),
      );
    expect(cut).toEqual([]);
    await looksRight(page);
    await aside.click();
    await expect(aside).toHaveCount(0);
    expect(await places(page)).toEqual(old);
  });

  test("the first dish is as high as it will be with Not for a while beside it", async ({
    page,
  }) => {
    await page.setViewportSize(SMALL);
    // It has room beside "3 to buy", but not beside "Not for a while".
    await page.route("**/rest/v1/*?*short_title*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /"short_title":\s*(null|"[^"]*")/g,
        '"short_title":"Something warm"',
      );
      await route.fulfill({ response, body });
    });
    await db
      .from("stock_items")
      .delete()
      .not("household_id", "is", null)
      .throwOnError();
    await page.goto(HOME);
    await rowOf(page, day(1), "dinner").click();
    await otherName(page);
    const old = await places(page);
    const rows = sheet(page).getByRole("radio");
    await rows.nth(1).click();
    await expect(rows.nth(1)).toBeChecked();
    await expect(sheet(page).getByText("Not for a while")).toBeVisible();
    expect(await places(page)).toEqual(old);
    await looksRight(page);
  });

  test("a dish says what it is made of and how much is to buy, and leads to its recipe", async ({
    page,
  }) => {
    const [tonight, tomorrow] = [await mealOn(today), await mealOn(day(1))];
    const foods = async (meal: Meal) => {
      const { data } = await db
        .from("planned_uses")
        .select("name, product_id, grams, is_open, is_optional, is_staple")
        .eq("planned_meal_id", meal.plan.id)
        .throwOnError();
      return data;
    };
    // Nothing at home: everything has to be bought, but salt and what the dish can do without.
    await db
      .from("stock_items")
      .delete()
      .not("household_id", "is", null)
      .throwOnError();
    const count = async (meal: Meal) =>
      (await foods(meal)).filter(
        (food) =>
          !food.is_optional &&
          !food.is_staple &&
          (food.is_open || (food.grams ?? 0) > 0),
      ).length;
    await page.goto(HOME);
    const [made, details] = [
      page.locator("main h1 + p"),
      page.locator("main p").nth(1),
    ];
    await expect(made).toHaveText(/^\p{Lu}[^,]+(, [^,]+){1,2}$/u);
    await expect(details).toHaveText(
      `${tonight.minutes} minutes, ${await count(tonight)} to buy`,
    );
    const names = (await foods(tonight)).map((f) => f.name);
    for (const food of one(await made.textContent()).split(", "))
      expect(names.map((n) => n?.toLowerCase())).toContain(food.toLowerCase());
    // The days below stay calm.
    await expect(page.locator("section.day .under")).toHaveCount(0);
    await expect(page.locator("section.day:visible")).not.toContainText(
      ["to buy"],
      SEEN,
    );
    await looksRight(page);

    // The sheet says the same about the same dish.
    await page.getByRole("button", { name: "Change dinner" }).click();
    const chosen = dish(page, nameOf(tonight));
    await expect(chosen).toBeChecked();
    await expect(chosen.locator(".under")).toHaveText(
      one(await made.textContent()),
    );
    await expect(chosen.locator(".note")).toHaveText(
      `${await count(tonight)} to buy`,
    );
    for (const one of await sheet(page).locator(".under:visible").all())
      await expect(one).not.toHaveText("");
    expect(await remarksIn(page)).toHaveLength(5);
    await done(page);

    await rowOf(page, day(1), "dinner").click();
    await expect(dish(page, nameOf(tomorrow)).locator(".note")).toHaveText(
      `${await count(tomorrow)} to buy`,
    );
    await sheet(page).getByRole("link", { name: "See the recipe" }).click();
    await expect(page).toHaveURL(
      `/recipes/${tomorrow.plan.recipeId}?meal=${tomorrow.plan.id}`,
    );
    const title = page.locator("main h1:visible");
    await expect(title).toHaveText(tomorrow.plan.title);
    await page.goBack();
    await expect(title).toHaveText(nameOf(tonight));
    await expect(sheet(page)).toHaveCount(0);

    // What is over is bought already.
    const past = await mealOn(day(-1));
    await page.goto("/earlier");
    const open = () =>
      page
        .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
        .click();
    await open();
    await sheet(page).getByText("We had another dish").click();
    await expect(dish(page, nameOf(past)).locator(".under")).not.toHaveText("");
    await expect(sheet(page).locator(".note:visible")).toHaveCount(0);
    await looksRight(page);
    await done(page);
    await open();
    await sheet(page).getByRole("link", { name: "See the recipe" }).click();
    await expect(title).toHaveText(past.plan.title);

    // Typed words have no recipe.
    const plan = planWithoutRecipe(planning, eaters, {
      newId: past.plan.id,
      date: day(-1),
      slot: "dinner",
      title: "Something typed",
      meal: past,
    });
    const look = { shortTitle: null, minutes: null };
    await run(replaceDish(past, plan, look, await allMeals(), ""));
    await page.goto("/earlier");
    await open();
    await expect(sheet(page).getByText("We had another dish")).toBeVisible();
    await expect(sheet(page).getByRole("link")).toHaveCount(0);
    await sheet(page).getByText("We had another dish").click();
    await otherName(page);
    await expect(sheet(page).getByRole("link")).toHaveCount(0);
  });

  test("somebody eats out, then everybody, and a dish brings them back", async ({
    page,
  }) => {
    await page.goto(HOME);
    const [first] = eaters.map((e) => e.name);
    const before = await mealOn(today);
    await page.getByRole("button", { name: "Change dinner" }).click();
    const seat = (name: string | undefined) =>
      sheet(page).getByRole("checkbox", { name: one(name) });
    await seat(first).click();
    await expect(toast(page)).toContainText(`${first} eats out tonight`);
    await expect(page.locator("main p").nth(1)).toHaveText(
      new RegExp(`^${before.minutes} minutes, (\\d+ to buy|all at home)$`),
    );
    await expect(page.locator("main p").nth(2)).toHaveText(`without ${first}`);
    const smaller = await mealOn(today);
    for (const [i, part] of smaller.plan.components.entries())
      expect(part.cookedG).toBeLessThan(one(before.plan.components[i]).cookedG);

    // Quickly, one after the other, without waiting for an answer.
    let answers = 0;
    page.on("response", (response) => {
      if (response.url().endsWith("/rpc/change_meal")) answers++;
    });
    await seat(first).click();
    await seat(first).click();
    await seat(first).click();
    await expect(seat(first)).toBeChecked();
    await expect.poll(() => answers).toBe(3);
    const back = await mealOn(today);
    for (const [i, part] of back.plan.components.entries())
      expect(part.cookedG).toBeCloseTo(
        one(before.plan.components[i]).cookedG,
        0,
      );

    await dish(page, "Eating out").click();
    await expect(dish(page, "Eating out")).toBeChecked();
    for (const { name } of eaters) await expect(seat(name)).not.toBeChecked();
    await expect(page.locator("main h1")).toHaveText("Eating out");
    await expect(page.locator("main .main")).toHaveCount(0);
    await looksRight(page);
    await dish(page, nameOf(before)).click();
    for (const { name } of eaters) await expect(seat(name)).toBeChecked();
    await expect(page.locator("main h1")).toHaveText(nameOf(before));
  });

  test("the search finds saved recipes and leads to a new one", async ({
    page,
  }) => {
    await page.goto(HOME);
    const now = await mealOn(day(1), "breakfast");
    await rowOf(page, day(1), "breakfast").click();
    // A dish that is not offered for breakfast can still be found.
    const wanted = one(
      planning.dishes.find(
        (d) => !d.isArchived && !d.candidate.slots.includes("breakfast"),
      ),
    );
    const name = nameOfRecipe(wanted.recipe.id);
    const field = sheet(page).getByRole("textbox");
    await expect(dish(page, nameOf(now))).toBeChecked();
    await field.fill(name.slice(0, 5).toUpperCase());
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    await expect(toast(page)).toContainText(name);

    await field.fill("Zzz unknown dish");
    await expect(sheet(page).getByRole("radio")).toHaveCount(0);
    const link = sheet(page).getByRole("link", { name: "Zzz" });
    await expect(link).toHaveAttribute(
      "href",
      "/recipes/new?q=Zzz%20unknown%20dish",
    );
    await looksRight(page);
    await link.click();
    await page.waitForURL("**/recipes/new?q=*");
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      nameOf(await mealOn(today)),
    );
    await expect(sheet(page)).toHaveCount(0);
  });

  test("plans two more days with one tap, and takes them back", async ({
    page,
  }) => {
    await page.goto(HOME);
    await page.getByRole("button", { name: "Plan more days" }).click();
    const rows = sheet(page).locator(".row");
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toHaveText(
      `1 dayonly ${dayAndNumber(day(COMING + 1))}`,
    );
    await looksRight(page);
    // Twice, as some people tap: the second one must not plan another day while the sheet slides away.
    await sheet(page).evaluate((element) => {
      const tap = (n: number) =>
        element.querySelectorAll<HTMLElement>(".row")[n]?.click();
      tap(1);
      setTimeout(() => tap(0), 60);
    });
    await expect(sheet(page)).toHaveCount(0);
    await expect(toast(page)).toContainText(
      `Planned until ${dayAndNumber(day(COMING + 2))}`,
    );
    await expect
      .poll(async () => (await allMeals()).at(-1)?.plan.date)
      .toBe(day(COMING + 2));
    for (const n of [COMING + 1, COMING + 2])
      for (const slot of SLOTS)
        await expect(rowOf(page, day(n), slot)).toContainText(
          nameOf(await mealOn(day(n), slot)),
        );
    await undo(page);
    await expect(rowOf(page, day(COMING + 1), "dinner")).toHaveCount(0);
    await expect
      .poll(async () => (await allMeals()).length)
      .toBe((PAST + 1 + COMING) * SLOTS.length);
  });

  test("nothing planned: a dish for tonight, or whole days from today", async ({
    page,
  }) => {
    await db.from("planned_meals").delete().gte("date", today).throwOnError();
    await page.goto(HOME);
    await expect(page.locator("main h1")).toHaveText("Nothing planned");
    await looksRight(page);
    await page.getByRole("button", { name: "Choose a dish" }).click();
    // The first dish brings the names below it. No row moves, neither then nor when it is taken back.
    const name = await otherName(page);
    const seats = sheet(page).getByRole("checkbox");
    await expect(seats).toHaveCount(0);
    const old = await places(page, 7);
    await looksRight(page);
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    await expect(seats).toHaveCount(eaters.length);
    expect((await places(page)).slice(0, old.length)).toEqual(old);
    await expect(toast(page)).toContainText(name);
    expect(nameOf(await mealOn(today))).toBe(name);
    await undo(page);
    await expect(seats).toHaveCount(0);
    expect(await places(page, 7)).toEqual(old);
    await expect(page.locator("main h1")).toHaveText("Nothing planned");
    await sheet(page).getByRole("button", { name: "Done" }).click();

    await expect(page.getByText("Plan more days")).toHaveCount(0);
    await page.getByRole("button", { name: "Plan some days" }).click();
    await expect(sheet(page).locator(".row").first()).toHaveText(
      `1 dayonly ${dayAndNumber(today)}`,
    );
    await sheet(page).locator(".row").nth(1).click();
    await expect(page.getByRole("link", { name: "Cook" })).toBeVisible();
    await expect(rowOf(page, day(1), "dinner")).toBeVisible();
    await expect
      .poll(async () => {
        const meals = await allMeals();
        return meals.filter((m) => m.plan.date === day(1)).length;
      })
      .toBe(3);
  });

  test("a dish without any nutrition can be planned: ordinary portions for everybody", async ({
    page,
  }) => {
    const product = randomUUID();
    const title = "Test: nobody knows the numbers";
    const base = { aisle: "other", food_group: "other", location: "cupboard" };
    await db
      .rpc("save_product", {
        p: {
          ...base,
          id: product,
          name: `Test food ${product}`,
          nutrition_source: "missing",
          usable_fraction: 1,
          measures: [],
        },
      })
      .throwOnError();
    await db
      .rpc("save_recipe", {
        p: {
          id: randomUUID(),
          title,
          servings: 4,
          slots: ["dinner"],
          tags: [],
          steps: [{ title: null, text: "Cook.", minutes: null }],
          components: [
            {
              name: "All of it",
              role: "mixed",
              cooked_weight_g: null,
              ingredients: [{ product_id: product, grams: 1000, unit: "g" }],
            },
          ],
        },
      })
      .throwOnError();
    const before = await mealOn(today);
    await page.goto(HOME);
    await page.getByRole("button", { name: "Change dinner" }).click();
    await sheet(page).getByRole("textbox").fill("nobody knows");
    await dish(page, title).click();
    await expect(dish(page, title)).toBeChecked();
    await expect(toast(page)).toContainText(title);
    const { plan } = await mealOn(today);
    expect(plan.portions.map((p) => p.grams)).toEqual([250, 250, 250]);
    expect(plan.components.map((c) => [c.cookedG, c.kcal])).toEqual([[750, 0]]);
    expect(plan.boosters).toEqual([]);
    await undo(page);
    // It stays on the list, to be chosen again.
    await expect(dish(page, title)).not.toBeChecked();
    await expect
      .poll(async () => (await mealOn(today)).plan.recipeId)
      .toBe(before.plan.recipeId);
  });

  test("a write that is refused for good puts the old dish back", async ({
    page,
  }) => {
    await page.goto(HOME);
    const before = await mealOn(today);
    await page.route("**/rpc/change_meal", (route) =>
      route.fulfill({
        status: 403,
        json: { code: "42501", message: "no", details: null, hint: null },
      }),
    );
    await page.getByRole("button", { name: "Change dinner" }).click();
    await dish(page, await otherName(page)).click();
    await expect(toast(page)).toHaveText("Not saved. Try again.");
    await expect(dish(page, nameOf(before))).toBeChecked();
    await expect(page.locator("main h1")).toHaveText(nameOf(before));
  });

  test("a lost answer is asked for again, and nobody is told about another phone", async ({
    page,
  }) => {
    // A correction is one request. Its first answer gets lost after the database has done its work.
    await page.goto("/earlier");
    const meal = await mealOn(day(-1));
    const who = one(eaters[0]);
    await run(recordEaten(meal, who.id, { how: "less" }, ""));
    await page.reload();
    let requests = 0;
    await page.route("**/rpc/change_meal", async (route) => {
      if (++requests > 1) return route.continue();
      await route.fetch();
      await route.abort("connectionreset");
    });
    await page
      .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
      .click();
    await sheet(page).getByText("We had another dish").click();
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(toast(page)).toContainText(name, { timeout: 15_000 });
    expect(requests).toBe(2);
    expect(nameOf(await mealOn(day(-1)))).toBe(name);
  });

  test("without a connection it says so and tries again", async ({ page }) => {
    let isDown = true;
    await page.route("**/rest/v1/**", (route) =>
      isDown ? route.abort("connectionrefused") : route.continue(),
    );
    await page.goto(HOME);
    await expect(page.getByText("No connection")).toBeVisible({
      timeout: 15_000,
    });
    await checkLook(page);
    isDown = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("main h1")).toBeVisible({ timeout: 15_000 });
  });
});

test("the name of a dish is never cut: beside a long remark it goes on in a second line", async ({
  page,
}) => {
  const [first, second, third] = eaters;
  const LONG = "Slow-roasted something with springtime vegetables";
  const phone = one(page.viewportSize());
  await page.route("**/rest/v1/planned_meals?*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /"short_title":\s*(null|"[^"]*")/g,
      `"short_title":"${LONG}"`,
    );
    await route.fulfill({ response, body });
  });
  await run(leave(await mealOn(day(1)), one(first).id, null, [], ""));
  await run(leave(await mealOn(day(2)), one(first).id, null, [], ""));
  await run(leave(await mealOn(day(2)), one(third).id, null, [], ""));
  for (const { id } of [one(first), one(third)])
    await run(recordEaten(await mealOn(day(-2)), id, { how: "nothing" }, ""));
  const isWhole = async (date: IsoDate, note: string) => {
    const row = page.getByRole("button", {
      name: `${date > today ? longDay(date) : shortDay(date)}, dinner: ${LONG}, ${note}`,
      exact: true,
    });
    for (const size of [SMALL, phone]) {
      await page.setViewportSize(size);
      const name = row.locator(".what");
      await expect(name).toHaveText(LONG, SEEN);
      expect(one(await name.boundingBox()).height).toBeGreaterThan(40);
      const cut = await page
        .locator("section.day .what")
        .evaluateAll((all) =>
          all
            .filter((e) => e.scrollWidth > e.clientWidth)
            .map((e) => e.textContent),
        );
      expect(cut).toEqual([]);
    }
  };
  await page.goto(HOME);
  await isWhole(day(1), `without ${one(first).name}`);
  await isWhole(day(2), `only ${one(second).name}`);
  await looksRight(page);
  await page.goto("/earlier");
  await isWhole(
    day(-2),
    `${one(first).name} and ${one(third).name} ate nothing`,
  );
  await looksRight(page);

  // The row does not say what somebody had instead; the sheet says all of it.
  const other = { how: "other", title: LONG, guess: null } as const;
  await run(recordEaten(await mealOn(day(-3)), one(second).id, other, ""));
  await page.reload();
  await page.setViewportSize(SMALL);
  await page
    .getByRole("button", { name: `${shortDay(day(-3))}, dinner` })
    .click();
  const said = sheet(page).getByText(LONG).and(page.locator(".do *"));
  await expect(said).toBeVisible();
  expect(
    await said.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(0);
  await looksRight(page);
});

test.describe("Earlier meals", () => {
  const open = async (page: Page, date: IsoDate) => {
    await page.goto("/earlier");
    await page
      .getByRole("button", { name: `${shortDay(date)}, dinner` })
      .click();
  };
  const person = (page: Page, name: string) =>
    sheet(page).getByRole("button", { name });

  test("newest first, today without dinner, only what was different is said", async ({
    page,
  }) => {
    const [first, , third] = eaters;
    await run(
      recordEaten(await mealOn(day(-2)), one(third).id, { how: "more" }, ""),
    );
    await run(leave(await mealOn(day(-3)), one(first).id, null, [], ""));
    const days = page.locator("section.day");
    // What is still ahead stands on Meals, not here.
    await page.clock.setFixedTime(todayAt(9, 30));
    await page.goto("/earlier");
    await expect(days).toHaveCount(PAST);
    await page.clock.setFixedTime(todayAt(15, 0));
    await page.reload();
    await expect(days).toHaveCount(PAST + 1);
    await expect(days.first().getByRole("button")).toHaveCount(2);
    await expect(days.first()).toContainText("Today");
    await expect(days.nth(1)).toContainText(shortDay(day(-1)));
    await expect(days.nth(1).locator(".note")).toHaveCount(0);
    await expect(days.nth(2).locator(".note")).toHaveText(
      `${one(third).name} ate more`,
    );
    await expect(days.nth(3).locator(".note")).toHaveText(
      `without ${one(first).name}`,
    );
    await looksRight(page);

    const other = {
      how: "other",
      title: "Something typed",
      guess: null,
    } as const;
    await run(recordEaten(await mealOn(day(-2)), one(third).id, other, ""));
    await run(leave(await mealOn(day(-3)), one(third).id, null, [], ""));
    await page.reload();
    // What it was stands in the sheet.
    await expect(days.nth(2).locator(".note")).toHaveText(
      `${one(third).name} ate something else`,
    );
    await expect(days.nth(3).locator(".note")).toHaveText(
      `only ${one(eaters[1]).name}`,
    );

    // Two stories in one meal: nobody is left out.
    await run(leave(await mealOn(day(-1)), one(third).id, null, [], ""));
    await run(
      recordEaten(await mealOn(day(-1)), one(first).id, { how: "more" }, ""),
    );
    await page.reload();
    await expect(days.nth(1).locator(".note")).toHaveText(
      `${one(first).name} and ${one(third).name} ate differently`,
    );
    await looksRight(page);
  });

  test("Done saves what is typed, like the return key; Escape and a tap beside the sheet do not", async ({
    page,
  }) => {
    await page.route("**/api/meals/typed", (route) =>
      route.fulfill({ json: { ok: true, foods: [] } }),
    );
    const who = one(eaters[1]);
    const words = "Zzz from the bakery";
    const said = async () => howOf(await mealOn(day(-1)), who.id);
    let writes = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/rpc/change_meal")) writes++;
    });
    const type = async () => {
      await page
        .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
        .click();
      await person(page, who.name).click();
      await sheet(page).getByRole("textbox").fill(words);
    };
    await page.goto("/earlier");
    await type();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await type();
    await page.mouse.click(20, 20);
    await expect(sheet(page)).toHaveCount(0);
    expect(writes).toBe(0);
    expect(await said()).toBeNull();

    await type();
    await done(page);
    await expect(sheet(page)).toHaveCount(0);
    await expect(toast(page)).toContainText(`${who.name}: ${words}`);
    expect(await said()).toMatchObject({ how: "other", title: words });

    // The same for a dish that everybody had.
    await page
      .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
      .click();
    await sheet(page).getByText("We had another dish").click();
    await otherName(page);
    await sheet(page).getByRole("textbox").fill(words);
    await done(page);
    await expect(toast(page)).toContainText(words);
    await expect.poll(async () => nameOf(await mealOn(day(-1)))).toBe(words);
  });

  test("one person had more, then something typed, then another dish, then as planned", async ({
    page,
  }) => {
    const who = one(eaters[1]);
    const said = async () => howOf(await mealOn(day(-1)), who.id);
    await open(page, day(-1));
    await expect(person(page, who.name)).toContainText("as planned");
    await looksRight(page);

    await person(page, who.name).click();
    await expect(sheet(page).getByRole("heading")).toHaveText(
      `What did ${who.name} eat?`,
    );
    await looksRight(page);
    await dish(page, "More").click();
    await expect(person(page, who.name)).toContainText("more");
    await expect(toast(page)).toContainText(`${who.name} ate more`);
    expect(await said()).toEqual({ how: "more" });

    // Made-up foods: 2 x 200 g of 100 kcal, and 100 g of 50 kcal. The sample AI and the real table play no part.
    await page.route("**/api/meals/typed", (route) =>
      route.fulfill({
        json: {
          ok: true,
          foods: [
            { name: "test taco", count: 2, size: "not_said" },
            { name: "test salad", count: 1, size: "medium" },
          ],
        },
      }),
    );
    await page.route("**/rest/v1/reference_foods*", (route) =>
      route.fulfill({
        json: [
          { name: "Test taco", kcal: 100, grams: 200 },
          { name: "Test salad", kcal: 50, grams: 100 },
        ].map(({ name, kcal, grams }) => ({
          name,
          kcal,
          protein_g: 5,
          measures: [{ unit: "medium", grams }],
        })),
      }),
    );
    await person(page, who.name).click();
    const words = "two tacos and a small salad";
    await sheet(page).getByRole("textbox").fill(words);
    await sheet(page).getByRole("textbox").press("Enter");
    await expect(person(page, who.name)).toContainText(words);
    await expect(toast(page)).toContainText(words);
    // An ordinary meal at first, until the words are read.
    await expect.poll(said, { timeout: 25_000 }).toMatchObject({
      how: "other",
      title: words,
      guess: { source: "description", kcal: 450, missingCount: 0 },
    });

    await person(page, who.name).click();
    await looksRight(page);
    await dish(page, "big").click();
    await expect(toast(page)).toContainText("big meal");
    const big = await said();
    const target = one(planning.targets.find((t) => t.eaterId === who.id));
    expect(big?.how === "other" && big.guess?.kcal).toBeGreaterThan(
      target.kcalTarget * 0.4,
    );

    await person(page, who.name).click();
    const other = nameOfRecipe(
      one(
        planning.dishes.find(
          (d) =>
            !d.isArchived &&
            d.candidate.kcal > 300 &&
            d.candidate.slots.includes("lunch"),
        ),
      ).recipe.id,
    );
    await sheet(page).getByRole("textbox").fill(other);
    await dish(page, other).click();
    await expect(toast(page)).toContainText(`${who.name}: ${other}`);
    const ate = await said();
    expect(ate).toMatchObject({ how: "other", title: other });
    expect(ate?.how === "other" && ate.guess?.kcal).toBeGreaterThan(200);

    await person(page, who.name).click();
    await dish(page, "As planned").click();
    await expect(toast(page)).toContainText("as planned");
    expect(await said()).toBeNull();
    await undo(page);
    await expect(person(page, who.name)).toContainText(other);
  });

  test("everybody had another dish, or a typed one, and somebody was not there", async ({
    page,
  }) => {
    const before = await mealOn(day(-1));
    const who = one(eaters[0]);
    await open(page, day(-1));
    await sheet(page).getByText("We had another dish").click();
    await expect(sheet(page).getByText("Who ate it?")).toBeVisible();
    await looksRight(page);
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    await sheet(page).getByRole("checkbox", { name: who.name }).click();
    await expect(toast(page)).toContainText(`${who.name} ate out`);
    const now = await mealOn(day(-1));
    expect(nameOf(now)).toBe(name);
    expect(now.plan.portions.some((p) => p.eaterId === who.id)).toBe(false);

    await sheet(page).getByRole("textbox").fill("Zzz from the freezer");
    await sheet(page).getByRole("textbox").press("Enter");
    await expect(dish(page, "Zzz from the freezer")).toBeChecked();
    await expect(toast(page)).toContainText("Zzz from the freezer");
    expect((await mealOn(day(-1))).plan).toMatchObject({
      recipeId: null,
      title: "Zzz from the freezer",
      components: [],
    });
    await dish(page, nameOf(before)).click();
    await expect(dish(page, nameOf(before))).toBeChecked();
    await sheet(page).getByRole("button", { name: "Done" }).click();

    // The person who was out can be brought back from the meal itself.
    await page
      .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
      .click();
    await expect(person(page, who.name)).toContainText("ate out");
    await person(page, who.name).click();
    await looksRight(page);
    // How big that meal was changes nothing about where it was.
    await dish(page, "small").click();
    await expect(toast(page)).toContainText("small meal");
    await expect(person(page, who.name)).toContainText("ate out");
    await person(page, who.name).click();
    await expect(dish(page, "Ate out")).toBeChecked();
    await expect(dish(page, "small")).toBeChecked();
    await dish(page, "Ate here").click();
    await expect(person(page, who.name)).toContainText("as planned");
    await expect(toast(page)).toContainText("ate here");
    const back = await mealOn(day(-1));
    expect(howOf(back, who.id)).toBeNull();
    expect(back.plan.portions.some((p) => p.eaterId === who.id)).toBe(true);
  });
});

test.describe("a past meal nobody planned", () => {
  const forget = async (date: IsoDate, slot: Slot) =>
    db
      .from("planned_meals")
      .delete()
      .eq("id", (await mealOn(date, slot)).plan.id)
      .throwOnError();
  const row = (page: Page, date: IsoDate, slot: Slot) =>
    page.getByRole("button", {
      name: `${date === today ? "Today" : shortDay(date)}, ${slot}:`,
    });

  test("a dish from the recipes is filled in, then what one person ate, and Undo empties it again", async ({
    page,
  }) => {
    await forget(day(-1), "lunch");
    const others = await allMeals();
    await page.goto("/earlier");
    const lunch = row(page, day(-1), "lunch");
    await expect(lunch).toHaveText("Lunch Nothing planned", SEEN);
    await expect(lunch).toHaveAttribute("data-dim", "true");
    await expect(page.getByText("Nothing planned")).toHaveCount(1);
    await looksRight(page);

    await lunch.click();
    await expect(sheet(page).getByRole("heading").first()).toHaveText(
      `${longDay(day(-1))} lunch`,
    );
    await expect(
      sheet(page).getByRole("textbox", { name: "Something else" }),
    ).toBeVisible();
    const name = await otherName(page);
    await looksRight(page);
    await dish(page, name).click();
    await expect(dish(page, name)).toBeChecked();
    await expect(toast(page)).toContainText(`${name} on ${longDay(day(-1))}`);
    const meal = await mealOn(day(-1), "lunch");
    expect(nameOf(meal)).toBe(name);
    expect(new Set(meal.plan.portions.map((p) => p.eaterId)).size).toBe(
      eaters.length,
    );
    await looksRight(page);
    await undo(page);
    await expect(dish(page, name)).not.toBeChecked();
    await expect.poll(allMeals).toEqual(others);

    await dish(page, name).click();
    await expect(toast(page)).toContainText(name);
    await done(page);
    await expect(lunch).toContainText(name);
    await lunch.click();
    const who = one(eaters[2]).name;
    await sheet(page).getByRole("button", { name: who }).click();
    await dish(page, "Less").click();
    await expect(toast(page)).toContainText(`${who} ate less`);
    await done(page);
    await expect(lunch).toContainText(`${who} ate less`);
    expect(howOf(await mealOn(day(-1), "lunch"), one(eaters[2]).id)).toEqual({
      how: "less",
    });
  });

  test("typed words, somebody who was not there, and everybody out", async ({
    page,
  }) => {
    for (const slot of SLOTS) await forget(day(-2), slot);
    await page.goto("/earlier");
    await expect(page.getByText("Nothing planned")).toHaveCount(3);
    await row(page, day(-2), "dinner").click();
    const words = "Zzz from the freezer";
    await sheet(page).getByRole("textbox").fill(words);
    await sheet(page).getByRole("textbox").press("Enter");
    await expect(dish(page, words)).toBeChecked();
    const who = one(eaters[0]).name;
    await sheet(page).getByRole("checkbox", { name: who }).click();
    await expect(toast(page)).toContainText(`${who} ate out`);
    await done(page);
    await expect(row(page, day(-2), "dinner")).toHaveText(
      `Dinner ${words} without ${who}`,
      SEEN,
    );
    expect((await mealOn(day(-2))).plan).toMatchObject({
      recipeId: null,
      title: words,
    });

    await row(page, day(-2), "lunch").click();
    await dish(page, "Ate out").click();
    await expect(toast(page)).toContainText("Eating out");
    await done(page);
    await expect(row(page, day(-2), "lunch")).toHaveText(
      "Lunch Eating out",
      SEEN,
    );
    expect(isEveryoneOut(await mealOn(day(-2), "lunch"))).toBe(true);
    await expect(page.getByText("Nothing planned")).toHaveCount(1);
    await looksRight(page);
  });

  test("today's lunch counts as missing only after 14:00, and a refused write empties the row again", async ({
    page,
  }) => {
    await forget(today, "lunch");
    await page.clock.install({ time: todayAt(13, 58) });
    await page.goto("/earlier");
    await expect(row(page, today, "breakfast")).toBeVisible();
    await expect(row(page, today, "lunch")).toHaveCount(0);
    await page.clock.pauseAt(todayAt(13, 59));
    await page.clock.runFor(61_000);
    await expect(row(page, today, "lunch")).toHaveText(
      "Lunch Nothing planned",
      SEEN,
    );
    await expect(row(page, today, "dinner")).toHaveCount(0);
    await page.clock.resume();

    await page.route("**/rpc/change_meal", (route) =>
      route.fulfill({ status: 400, json: { code: "22000", message: "no" } }),
    );
    await row(page, today, "lunch").click();
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(toast(page)).toContainText("Not saved");
    await expect(dish(page, name)).not.toBeChecked();
    await done(page);
    await expect(row(page, today, "lunch")).toHaveText(
      "Lunch Nothing planned",
      SEEN,
    );
  });
});

/** A dinner recipe that is not on the table tonight, tomorrow or the day after. */
async function freeDinner(): Promise<string> {
  const planned = await Promise.all(
    [0, 1, 2, 3].map(async (n) => (await mealOn(day(n))).plan.recipeId),
  );
  return one(
    planning.dishes.find(
      (d) =>
        !d.isArchived &&
        d.candidate.slots.includes("dinner") &&
        !planned.includes(d.recipe.id),
    ) ?? planning.dishes.find((d) => d.recipe.id === planned[3]),
  ).recipe.id;
}

test("a recipe goes to a dinner; a second tap moves it, and an empty day is filled around it", async ({
  page,
}) => {
  const recipeId = await freeDinner();
  const name = nameOfRecipe(recipeId);
  const before = await mealOn(day(1));
  await page.goto(`/recipes/${recipeId}`);
  await page.getByRole("button", { name: "Plan it" }).click();
  const place = (left: string) =>
    sheet(page).getByRole("radio").filter({ hasText: left });
  await expect(place("Tonight")).toContainText(nameOf(await mealOn(today)));
  await looksRight(page);

  await place(shortDay(day(1))).click();
  await expect(place(shortDay(day(1)))).toBeChecked();
  await expect(toast(page)).toContainText(`${name} on ${longDay(day(1))}`);
  expect(nameOf(await mealOn(day(1)))).toBe(name);

  const empty = day(COMING + 1);
  await expect(place(shortDay(empty))).toContainText("Nothing planned");
  await place(shortDay(empty)).click();
  await expect(toast(page)).toContainText(`${name} on ${longDay(empty)}`);
  expect(nameOf(await mealOn(empty))).toBe(name);
  expect(nameOf(await mealOn(day(1)))).toBe(nameOf(before));
  const filled = (await allMeals()).filter((m) => m.plan.date === empty);
  expect(filled).toHaveLength(3);
  expect(new Set(filled.map((m) => m.plan.recipeId)).size).toBe(3);
});

test("the days under Plan it stay where they are: a second tap in the same place changes nothing", async ({
  page,
}) => {
  const recipeId = await freeDinner();
  const name = nameOfRecipe(recipeId);
  await page.goto(`/recipes/${recipeId}`);
  const rows = sheet(page).getByRole("radio");
  const days = () => rows.locator(".left").allTextContents();
  const tops = async () => (await places(page, COMING + 2)).map(([, y]) => y);
  await page.getByRole("button", { name: "Plan it" }).click();
  const empty = day(COMING + 1);
  await expect(rows.last()).toHaveText(`${shortDay(empty)}Nothing planned`);
  const old = { days: await days(), tops: await tops() };
  const box = one(await rows.last().boundingBox());
  const tap = () =>
    page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await tap();
  await expect(rows.last()).toBeChecked();
  await expect(toast(page)).toContainText(`${name} on ${longDay(empty)}`);
  expect({ days: await days(), tops: await tops() }).toEqual(old);
  await tap();
  await page.waitForTimeout(1000);
  expect({ days: await days(), tops: await tops() }).toEqual(old);
  const planned = (await allMeals()).filter(({ plan }) => plan.date >= empty);
  expect(planned.map(({ plan }) => plan.date)).toEqual(SLOTS.map(() => empty));
  expect(nameOf(await mealOn(empty))).toBe(name);

  // Opened again, it offers the next day too.
  await sheet(page).getByRole("button", { name: "Done" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Plan it" }).click();
  await expect(rows.last()).toHaveText(
    `${shortDay(day(COMING + 2))}Nothing planned`,
  );
});

test.describe("two phones", () => {
  test("a change on one phone shows on the other within seconds", async ({
    page,
    secondPhone,
  }) => {
    await page.goto(HOME);
    await secondPhone.goto(HOME);
    const there = rowOf(secondPhone, day(1), "dinner");
    await expect(there).toContainText(nameOf(await mealOn(day(1))));
    await secondPhone.waitForTimeout(1500); // connected
    await rowOf(page, day(1), "dinner").click();
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(there).toContainText(name, { timeout: 5000 });
    await sheet(page)
      .getByRole("checkbox", { name: one(eaters[2]).name })
      .click();
    await expect(there).toContainText(`without ${one(eaters[2]).name}`, {
      timeout: 5000,
    });
  });

  test("a sheet follows the other phone on pages that show no meals themselves", async ({
    page,
    secondPhone,
  }) => {
    await secondPhone.goto(`/recipes/${await freeDinner()}`);
    await secondPhone.getByRole("button", { name: "Plan it" }).click();
    const place = sheet(secondPhone)
      .getByRole("radio")
      .filter({ hasText: shortDay(day(1)) });
    await expect(place).toBeVisible();
    await secondPhone.waitForTimeout(1500); // connected
    await page.goto(HOME);
    await rowOf(page, day(1), "dinner").click();
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(place).toContainText(name, { timeout: 5000 });
    await sheet(page).getByRole("button", { name: "Done" }).click();

    const who = one(eaters[1]);
    // A day in Nutrition listens for its own numbers only, so here the sheet has to do it.
    await secondPhone.goto(`/nutrition/${day(-1)}`);
    await secondPhone.locator("main button.row").last().click();
    const said = sheet(secondPhone).getByRole("button", { name: who.name });
    await expect(said).toContainText("as planned");
    await secondPhone.waitForTimeout(1500);
    await run(recordEaten(await mealOn(day(-1)), who.id, { how: "less" }, ""));
    await expect(said).toContainText("less", { timeout: 5000 });
  });

  test("a tap on an outdated meal changes nothing and says why", async ({
    page,
    secondPhone,
  }) => {
    // This phone does not hear about changes.
    await secondPhone.routeWebSocket(/realtime/, () => {});
    await secondPhone.goto(HOME);
    await rowOf(secondPhone, day(1), "dinner").click();
    await otherName(secondPhone);

    await page.goto(HOME);
    await rowOf(page, day(1), "dinner").click();
    const name = await otherName(page);
    await dish(page, name).click();
    await expect(toast(page)).toContainText(name);

    await dish(secondPhone, "Eating out").click();
    await expect(toast(secondPhone)).toHaveText("This meal was just changed.");
    await expect(dish(secondPhone, name)).toBeChecked();
    const now = await mealOn(day(1));
    expect(now.status).toBe("planned");
    expect(nameOf(now)).toBe(name);
  });

  test("Undo does not undo what the other phone did meanwhile", async ({
    page,
    secondPhone,
  }) => {
    const original = await mealOn(day(1));
    await page.goto(HOME);
    await rowOf(page, day(1), "dinner").click();
    const first = await otherName(page);
    await dish(page, first).click();
    await expect(toast(page)).toContainText(first);

    await secondPhone.goto(HOME);
    await rowOf(secondPhone, day(1), "dinner").click();
    await expect(dish(secondPhone, first)).toBeChecked();
    // Not the dish from before: putting that back is what Undo wants, too.
    const second = await otherName(secondPhone, nameOf(original));
    await dish(secondPhone, second).click();
    await expect(toast(secondPhone)).toContainText(second);

    await undo(page);
    await expect(toast(page)).toHaveText("This meal was just changed.");
    expect(nameOf(await mealOn(day(1)))).toBe(second);
  });

  test("both plan the same day at the same moment: one plan, no double meals", async ({
    page,
    secondPhone,
  }) => {
    for (const phone of [page, secondPhone]) {
      await phone.goto(HOME);
      await phone.getByRole("button", { name: "Plan more days" }).click();
      await expect(sheet(phone).locator(".row")).toHaveCount(7);
      await phone.waitForTimeout(1000); // the planner has loaded
    }
    await Promise.all(
      [page, secondPhone].map((phone) =>
        sheet(phone).locator(".row").first().click(),
      ),
    );
    const said = await Promise.all(
      [page, secondPhone].map(async (phone) => {
        await expect(toast(phone)).toBeVisible();
        return toast(phone).locator("span").textContent();
      }),
    );
    expect(said.sort()).toEqual([
      `${dayAndNumber(day(COMING + 1))} is planned`,
      "This meal was just changed.",
    ]);
    const meals = (await allMeals()).filter(
      (m) => m.plan.date === day(COMING + 1),
    );
    expect(meals).toHaveLength(3);
    for (const phone of [page, secondPhone])
      await expect(rowOf(phone, day(COMING + 1), "dinner")).toBeVisible();
  });
});

test.describe("nothing of the other phone gets lost", () => {
  const REFUSED = "This meal was just changed.";
  /** Every write of a tap on a meal, also those that one tap must no longer need. */
  const WRITES =
    /\/rpc\/(change_meal|save_plan|replace_meal|cancel_meal|cancel_for_eater|record_intake|unconfirm_meal|remove_meals)$/;
  const seat = (page: Page, name: string) =>
    sheet(page).getByRole("checkbox", { name });
  /** What the screens say about a meal, and its pots. */
  const facts = async (date: IsoDate) => {
    const meal = await mealOn(date);
    return {
      name: nameOf(meal),
      status: meal.status,
      out: eaters.map(({ id }) => isOut(meal, id)),
      said: eaters.map(({ id }) => howOf(meal, id)),
      pots: meal.plan.components.map((c) => [c.cookedG, c.cookedGMeasured]),
      plates: meal.plan.portions.map((p) => JSON.stringify(p)).toSorted(),
    };
  };

  test("a second tap is sent at once, also while the phone still reads what the first one changed", async ({
    page,
  }) => {
    await page.goto(HOME);
    await page.getByRole("button", { name: "Change dinner" }).click();
    await otherName(page); // the dishes are there
    const [first, , last] = eaters;
    let arrive = () => {};
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await page.route(/\/rest\/v1\/(?!rpc\/change_meal)/, async (route) => {
      await held;
      await route.continue().catch(() => {}); // the page may have given it up
    });
    const answer = () =>
      page.waitForResponse(/\/rpc\/change_meal$/, { timeout: 5000 });
    const [saved1] = await Promise.all([
      answer(),
      seat(page, one(first).name).click(),
    ]);
    expect(await saved1.json()).toBe("saved");
    await expect(toast(page)).toContainText(one(first).name);
    const [saved2] = await Promise.all([
      answer(),
      seat(page, one(last).name).click(),
    ]);
    expect(await saved2.json()).toBe("saved");
    arrive();
    expect((await facts(today)).out).toEqual([true, false, true]);
    await expect(seat(page, one(first).name)).not.toBeChecked();
    await expect(seat(page, one(last).name)).not.toBeChecked();
  });

  test("only the last of several quick taps offers Undo, and it takes back just that one", async ({
    page,
  }) => {
    await page.goto(HOME);
    await page.getByRole("button", { name: "Change dinner" }).click();
    await otherName(page); // the dishes are there
    const [first, second, last] = eaters;
    await seat(page, one(first).name).click();
    await expect(toast(page)).toContainText(`${one(first).name} eats out`);

    // From here on a request waits until the test lets it go.
    const waiting: (() => void)[] = [];
    await page.route(/\/rpc\/change_meal$/, async (route) => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      await route.continue();
    });
    const letGo = async () => {
      await expect.poll(() => waiting.length).toBe(1);
      const answer = page.waitForResponse(/\/rpc\/change_meal$/);
      waiting.pop()?.();
      expect(await (await answer).json()).toBe("saved");
    };
    await seat(page, one(last).name).click();
    await expect(toast(page)).toBeHidden(); // its Undo would come after the new tap
    await seat(page, one(second).name).click();
    await seat(page, one(second).name).click();
    await letGo();
    await letGo();
    await expect.poll(() => waiting.length).toBe(1); // two are saved, the last one is on its way
    await expect(toast(page)).toBeHidden();
    await letGo();
    await expect(toast(page)).toContainText(`${one(second).name} eats at home`);
    expect((await facts(today)).out).toEqual([true, false, true]);

    await undo(page);
    await letGo();
    expect((await facts(today)).out).toEqual([true, true, true]);
    await expect(toast(page)).toBeHidden();
  });

  test.describe("a pot weighed on the other phone", () => {
    let weights: { id: string; cooked_weight_g: number | null }[] = [];
    // A weight is remembered in the recipe, too. The next test starts without it.
    test.beforeEach(async () => {
      weights = (
        await db
          .from("recipe_components")
          .select("id, cooked_weight_g")
          .eq("recipe_id", one((await mealOn(today)).plan.recipeId))
          .throwOnError()
      ).data;
    });
    test.afterEach(async () => {
      for (const { id, cooked_weight_g } of weights)
        await db
          .from("recipe_components")
          .update({ cooked_weight_g })
          .eq("id", id)
          .throwOnError();
    });
    /** The plates page, ready to type a weight. */
    const scales = async (phone: Page) => {
      await phone.goto(`/plates/${(await mealOn(today)).plan.id}`);
      await phone.getByText("Weighed it?").click();
      const field = phone.getByLabel(/, cooked, in grams$/).first();
      await expect(field).toBeVisible();
      return async () => {
        await field.fill("1234");
        await field.press("Enter");
        await expect
          .poll(async () => (await facts(today)).pots.map(String))
          .toContain("1234,true");
        return facts(today);
      };
    };
    /** What one person ate, as a share of the plate as it is now. */
    const share = async (id: string) => {
      const { plan, records } = await mealOn(today);
      const sum = (list: { grams: number | null }[]) =>
        list.reduce((all, { grams }) => all + (grams ?? 0), 0);
      const items = one(records.find((r) => r.eaterId === id)).items;
      return (
        sum(items.filter((item) => item.kind === "part")) /
        sum(plan.portions.filter((p) => p.eaterId === id))
      );
    };
    for (const [how, factor] of [
      ["Less", 0.7],
      ["More", 1.5],
    ] as const)
      test(`${how} means the plate as it is now, not the one on the screen`, async ({
        page,
        secondPhone,
      }) => {
        const who = one(eaters[1]);
        const weigh = await scales(secondPhone);
        await page.routeWebSocket(/realtime/, () => {}); // this phone does not hear about changes
        await page.goto(`/plates/${(await mealOn(today)).plan.id}`);
        await page
          .getByRole("button", { name: "Something was different" })
          .click();
        await sheet(page).getByRole("button", { name: who.name }).click();
        const old = (await facts(today)).plates;
        expect((await weigh()).plates).not.toEqual(old);
        await dish(page, how).click();
        await expect(toast(page)).toContainText(
          `${who.name} ate ${how.toLowerCase()}`,
        );
        expect(await share(who.id)).toBeCloseTo(factor, 2);
        expect((await facts(today)).said[1]).toEqual({
          how: how.toLowerCase(),
        });
      });

    test("somebody was not there: said right after weighing on the same phone, on a slow connection", async ({
      page,
    }) => {
      const who = one(eaters[1]);
      await page.goto(`/plates/${(await mealOn(today)).plan.id}`);
      const open = page.getByRole("button", {
        name: "Something was different",
      });
      await open.click();
      await sheet(page).getByText("We had another dish").click();
      await otherName(page);
      await done(page); // now the phone has the meal from before the weight
      await page.getByText("Weighed it?").click();
      await page.route(/\/rest\/v1\//, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        await route.continue().catch(() => {}); // the page may have given it up
      });
      await page
        .getByLabel(/, cooked, in grams$/)
        .first()
        .fill("1234");
      await open.click(); // saves the weight, too
      await sheet(page).getByText("We had another dish").click();
      await seat(page, who.name).click();
      await expect(toast(page)).toContainText(`${who.name} ate out`);
      const now = await facts(today);
      expect(now.out).toEqual([false, true, false]);
      expect(now.pots[0]).toEqual([1234, true]);
    });

    test("weighed without a signal: both sheets show the meal, and the weight is saved when the signal is back", async ({
      page,
      context,
    }) => {
      const meal = await mealOn(today);
      // Without loading a page again, so that the phone has the meals.
      await page.goto(HOME);
      await page.getByRole("link", { name: "Cook" }).click();
      await page.getByRole("link", { name: "Serve" }).click();
      await page.getByText("Weighed it?").click();
      const field = page.getByLabel(/, cooked, in grams$/).first();
      await context.setOffline(true);
      await field.fill("1234");
      await field.press("Enter");

      await page
        .getByRole("button", { name: "Something was different" })
        .click();
      await expect(sheet(page).getByRole("heading")).toHaveText(nameOf(meal));
      for (const { name } of eaters)
        await expect(sheet(page).getByRole("button", { name })).toContainText(
          "as planned",
        );
      await done(page);
      // Back over the dish to Meals: these pages are still on the phone.
      for (const to of [/\/recipes\/[^/]+$/, /:\d+\/$/]) {
        await page.goBack();
        await page.waitForURL(to);
      }
      await page.getByRole("button", { name: "Change dinner" }).click();
      await expect(dish(page, nameOf(meal))).toBeChecked();
      for (const { name } of eaters)
        await expect(seat(page, name)).toBeChecked();
      expect((await facts(today)).pots[0]).not.toEqual([1234, true]);

      await context.setOffline(false);
      await expect
        .poll(async () => (await facts(today)).pots[0])
        .toEqual([1234, true]);
    });

    test("another dish from Meals, right after weighing on the same phone, on a slow connection", async ({
      page,
    }) => {
      // Without loading a page again, so that the phone still has the meals from before.
      await page.goto(HOME);
      await page.getByRole("link", { name: "Cook" }).click();
      await page.getByRole("link", { name: "Serve" }).click();
      await page.getByText("Weighed it?").click();
      const field = page.getByLabel(/, cooked, in grams$/).first();
      await field.fill("1234");
      await field.press("Enter");
      await expect(toast(page)).toContainText("1,234 g");
      await page.route(/\/rest\/v1\/planned_meals/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue().catch(() => {}); // the page may have given it up
      });
      await page.getByRole("link", { name: "Done" }).click();
      await page.getByRole("button", { name: "Change dinner" }).click();
      const other = await otherName(page);
      await dish(page, other).click();
      await expect(toast(page)).toContainText(other);
      expect(nameOf(await mealOn(today))).toBe(other);
    });

    const openDinner = async (page: Page) => {
      await page.routeWebSocket(/realtime/, () => {}); // this phone does not hear about changes
      await page.goto(HOME);
      await page.getByRole("button", { name: "Change dinner" }).click();
      return otherName(page);
    };
    /** Refused, and everything is as the other phone left it. */
    const stays = async (
      page: Page,
      weighed: Awaited<ReturnType<typeof facts>>,
    ) => {
      await expect(toast(page)).toHaveText(REFUSED);
      expect(await facts(today)).toEqual(weighed);
    };

    test("another dish is refused", async ({ page, secondPhone }) => {
      const weigh = await scales(secondPhone);
      const name = await openDinner(page);
      const weighed = await weigh();
      await dish(page, name).click();
      await stays(page, weighed);
      // Now the phone has seen it. The same tap counts.
      await expect(dish(page, weighed.name)).toBeChecked();
      await dish(page, name).click();
      await expect(toast(page)).toContainText(`${name} tonight`);
      expect((await facts(today)).name).toBe(name);
    });

    test("Eating out is refused", async ({ page, secondPhone }) => {
      const weigh = await scales(secondPhone);
      await openDinner(page);
      const weighed = await weigh();
      await dish(page, "Eating out").click();
      await stays(page, weighed);
    });

    test("one person who eats out is refused", async ({
      page,
      secondPhone,
    }) => {
      const weigh = await scales(secondPhone);
      await openDinner(page);
      const weighed = await weigh();
      await seat(page, one(eaters[0]).name).click();
      await stays(page, weighed);
      await expect(seat(page, one(eaters[0]).name)).toBeChecked();
    });

    test("one person who comes back is refused", async ({
      page,
      secondPhone,
    }) => {
      const dinner = await mealOn(today);
      await run(leave(dinner, one(eaters[2]).id, null, [dinner], ""));
      const weigh = await scales(secondPhone);
      await openDinner(page);
      const weighed = await weigh();
      await seat(page, one(eaters[2]).name).click();
      await stays(page, weighed);
      await expect(seat(page, one(eaters[2]).name)).not.toBeChecked();
    });

    test("Undo is refused", async ({ page, secondPhone }) => {
      const { name } = one(eaters[2]);
      await openDinner(page);
      await seat(page, name).click();
      await expect(toast(page)).toContainText(`${name} eats out tonight`);
      const weighed = await (await scales(secondPhone))();
      await undo(page);
      await stays(page, weighed);
    });
  });

  test("a record that the other phone corrected survives Undo", async ({
    page,
    secondPhone,
  }) => {
    const who = one(eaters[1]);
    const person = (phone: Page) =>
      sheet(phone).getByRole("button", { name: who.name });
    for (const phone of [page, secondPhone]) {
      await phone.goto("/earlier");
      await phone
        .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
        .click();
      await expect(person(phone)).toContainText("as planned");
    }
    await secondPhone.waitForTimeout(1500); // connected
    await person(page).click();
    await dish(page, "Less").click();
    await expect(toast(page)).toContainText(`${who.name} ate less`);
    await expect(person(secondPhone)).toContainText("less");
    await person(secondPhone).click();
    await dish(secondPhone, "Nothing").click();
    await expect(toast(secondPhone)).toContainText(`${who.name} ate nothing`);
    const corrected = await facts(day(-1));
    expect(corrected.said[1]).toEqual({ how: "nothing" });

    await undo(page);
    await expect(toast(page)).toHaveText(REFUSED);
    expect(await facts(day(-1))).toEqual(corrected);
    await expect(person(page)).toContainText("nothing");
    // The one who wrote it last can still take it back.
    await undo(secondPhone);
    await expect(person(secondPhone)).toContainText("less");
    await expect
      .poll(async () => (await facts(day(-1))).said[1])
      .toEqual({ how: "less" });
  });

  test.describe("the signal goes while somebody is marked as not there", () => {
    const [first, second] = [0, 1];
    /** Yesterday's dinner, of which one person already said that they ate less. */
    const start = async (page: Page) => {
      const meal = await mealOn(day(-1));
      const eater = one(eaters[second]);
      await run(recordEaten(meal, eater.id, { how: "less" }, ""));
      const before = await facts(day(-1));
      // What it has to be like when it worked: taken from the same change without any trouble.
      const now = await mealOn(day(-1));
      const change = leave(now, one(eaters[first]).id, null, [now], "");
      await run(change);
      const after = await facts(day(-1));
      await run(one(change.undo)());
      expect(await facts(day(-1))).toEqual(before);
      expect(after.said[second]).toEqual({ how: "less" });
      expect(after.out[first]).toBe(true);
      await page.goto("/earlier");
      await page
        .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
        .click();
      await sheet(page).getByText("We had another dish").click();
      await expect(seat(page, one(eaters[first]).name)).toBeChecked();
      return { before, after };
    };

    for (const passed of [0, 1])
      test(`the page closes after ${passed} request${passed === 1 ? "" : "s"}: ${passed ? "everything" : "nothing"} is saved`, async ({
        page,
      }) => {
        const { before, after } = await start(page);
        let sent = 0;
        let isCut = false;
        await page.route(WRITES, async (route) => {
          if (sent >= passed) {
            isCut = true;
            return route.abort("connectionfailed");
          }
          sent++;
          return route.continue();
        });
        await seat(page, one(eaters[first]).name).click();
        await expect
          .poll(async () => isCut || (await toast(page).isVisible()))
          .toBe(true);
        await page.close();
        const now = await facts(day(-1));
        expect(now).toEqual(passed ? after : before);
      });

    test("no answer arrives: the screen says what was saved, and a new try works", async ({
      page,
    }) => {
      const { before, after } = await start(page);
      const { name } = one(eaters[first]);
      let isDown = true;
      let reached = 0;
      await page.route(WRITES, async (route) => {
        if (!isDown) return route.continue();
        if (++reached === 1) await route.fetch(); // it is saved, but nobody hears of it
        await route.abort("connectionfailed");
      });
      await seat(page, name).click();
      await expect(toast(page)).toHaveText("Not saved. Try again.", {
        timeout: 20_000,
      });
      const now = await facts(day(-1));
      expect(now).toEqual(now.out[first] ? after : before);
      if (now.out[first]) await expect(seat(page, name)).not.toBeChecked();
      else await expect(seat(page, name)).toBeChecked();

      isDown = false;
      await seat(page, name).click();
      await expect(toast(page)).toContainText(
        `${name} ate ${now.out[first] ? "at home" : "out"}`,
      );
      expect(await facts(day(-1))).toEqual(now.out[first] ? before : after);
      await done(page);
    });
  });

  test.describe("a typed meal, while its words are still being read", () => {
    const who = () => one(eaters[1]);
    const words = "two tacos";
    const said = async () => howOf(await mealOn(day(-1)), who().id);
    const person = (page: Page) =>
      sheet(page).getByRole("button", { name: who().name });
    const say = async (page: Page, answer: string) => {
      await person(page).click();
      await dish(page, answer).click();
      await expect(toast(page)).toContainText(answer.toLowerCase());
    };
    /** Types the words. The answer arrives when the test says so. */
    const type = async (page: Page) => {
      let answer = () => {};
      const read = new Promise<void>((resolve) => {
        answer = resolve;
      });
      await page.route("**/api/meals/typed", async (route) => {
        await read;
        await route
          .fulfill({
            json: {
              ok: true,
              foods: [{ name: "test taco", count: 2, size: "not_said" }],
              isSample: true,
            },
          })
          .catch(() => {}); // the page may be closed
      });
      await page.route("**/rest/v1/reference_foods*", (route) =>
        route.fulfill({
          json: [
            {
              name: "Test taco",
              kcal: 100,
              protein_g: 5,
              measures: [{ unit: "medium", grams: 200 }],
            },
          ],
        }),
      );
      const asked = page.waitForRequest("**/api/meals/typed");
      await person(page).click();
      await sheet(page).getByRole("textbox").fill(words);
      await sheet(page).getByRole("textbox").press("Enter");
      await expect(toast(page)).toContainText(words);
      await asked;
      return answer;
    };
    test.beforeEach(async ({ page }) => {
      await page.goto("/earlier");
      await page
        .getByRole("button", { name: `${shortDay(day(-1))}, dinner` })
        .click();
    });

    test("it is saved already, also if the page is closed", async ({
      page,
    }) => {
      await type(page);
      await page.close();
      expect(await said()).toMatchObject({ how: "other", title: words });
    });

    test("the closer guess takes its place and says that it is a sample; Undo takes both back", async ({
      page,
    }) => {
      await say(page, "Less");
      const answer = await type(page);
      answer();
      await expect(person(page)).toContainText(`${words} (sample)`);
      await expect.poll(said).toMatchObject({
        title: `${words} (sample)`,
        guess: { source: "description", kcal: 400 },
      });
      await undo(page);
      await expect(person(page)).toContainText("less");
      await expect.poll(said).toEqual({ how: "less" });
    });

    for (const [then, left] of [
      ["Nothing", { how: "nothing" }],
      ["Undo", { how: "less" }],
    ] as const)
      test(`${then} counts, and the closer guess comes too late`, async ({
        page,
      }) => {
        await say(page, "Less");
        const answer = await type(page);
        if (then === "Undo") await undo(page);
        else await say(page, then);
        await expect.poll(said).toEqual(left);
        const read = page.waitForResponse("**/rest/v1/reference_foods*");
        answer();
        await read;
        await page.waitForTimeout(1000); // nothing more may be sent
        expect(await said()).toEqual(left);
        await expect(person(page)).toContainText(left.how);
      });
  });
});

test("without any recipe the first page leads to one", async ({ page }) => {
  await db.from("planned_meals").delete().neq("title", "").throwOnError();
  const { data: recipes } = await db
    .from("recipes")
    .update({ archived_at: new Date().toISOString() })
    .is("archived_at", null)
    .select("id")
    .throwOnError();
  try {
    await page.goto(HOME);
    await expect(page.locator("main h1")).toHaveText("Nothing planned");
    await expect(
      page.getByRole("link", { name: "Add a recipe" }),
    ).toHaveAttribute("href", "/recipes/new");
    await looksRight(page);
    await page.goto("/earlier");
    await expect(page.getByText("Nothing here yet.")).toBeVisible();
    await looksRight(page);
  } finally {
    await db
      .from("recipes")
      .update({ archived_at: null })
      .in(
        "id",
        recipes.map(({ id }) => id),
      )
      .throwOnError();
  }
});
