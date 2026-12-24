// The shopping list and food whose amount nobody knows yet, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";
import { FOODS } from "../../src/content/foods.ts";
import {
  type InStock,
  type ListItem,
  type MealUse,
  mealsFor,
  needsByMeal,
} from "../../src/domain/needs.ts";
import { tickTotal } from "../../src/domain/shopping.ts";
import { nameOfOne } from "../../src/domain/step-text.ts";

const ME = randomUUID();
const adult = randomUUID();
const chicken = randomUUID();
const carrots = randomUUID();
const salt = randomUUID();

type Row = Record<string, unknown>;
let db: PGlite;
let today: string;
/** One call as a signed-in account, like the app does it. */
const as = async (sql: string, ...params: unknown[]) => {
  let rows: Row[] = [];
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: ME, role: "authenticated" }),
    ]);
    await tx.query("set local role authenticated");
    rows = (await tx.query<Row>(sql, params)).rows;
  });
  return rows;
};

/** Grams, "to taste", or an amount nobody knows. */
type Amount = number | "to taste" | "open";
const line = (food: string, amount: Amount) => ({
  product_id: food,
  grams: typeof amount === "number" ? amount : null,
  quantity: typeof amount === "number" ? amount : null,
  unit: typeof amount === "number" ? "g" : "to_taste",
  amount_open: amount === "open",
});
/** A dish for one, planned for today. */
const plan = async (slot: "lunch" | "dinner", foods: [string, Amount][]) => {
  const dish = randomUUID();
  const part = randomUUID();
  await as("select save_recipe($1)", {
    id: dish,
    title: `Sample ${slot}`,
    servings: 1,
    slots: [slot],
    steps: [],
    components: [
      {
        id: part,
        name: "All",
        role: "mixed",
        cooked_weight_g: 500,
        ingredients: foods.map(([food, amount]) => line(food, amount)),
      },
    ],
  });
  const [answer] = await as("select save_plan($1) as said", [
    {
      id: randomUUID(),
      date: today,
      slot,
      recipe_id: dish,
      title: `Sample ${slot}`,
      leftover_of: null,
      is_pinned: false,
      extra_servings: 0,
      expected: null,
      eaters: [{ eater_id: adult, status: "eating", estimate: null }],
      components: [
        {
          position: 0,
          recipe_component_id: part,
          name: "All",
          role: "mixed",
          cooked_g: 500,
          batch_factor: 1,
          kcal: 100,
          protein_g: 10,
          carbs_g: 10,
          fat_g: 2,
          fiber_g: 0,
          missing_count: 0,
        },
      ],
      portions: [{ position: 0, eater_id: adult, grams: 500 }],
      boosters: [],
    },
  ]);
  assert.equal(answer?.said, "saved");
  return { dish, part };
};
const list = async () => {
  await as("select create_shopping_list($1::date[])", [today]);
};
/** What the phone reads. */
const row = async (food: string) =>
  (
    await as(
      `select id, state, need_g::float8 as need, bought_g::float8 as bought, amount_open as open, checked_at is not null as ticked
       from shopping_lines where closed_at is null and product_id = $1`,
      food,
    )
  )[0];
const look = async (food: string) => {
  const { id: _, ...rest } = (await row(food)) ?? {};
  return rest;
};
const stock = async (food: string) =>
  (
    await as(
      "select amount::float8 as amount, unit from stock_items where product_id = $1",
      food,
    )
  )[0];
const have = (food: string, amount: number) =>
  as("select set_stock($1)", [
    { product_id: food, location: "fridge", amount, unit: "g" },
  ]);

before(async () => {
  db = new PGlite();
  const sql = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(sql).sort())
    if (file.endsWith(".sql") && !file.endsWith("_auth_gate.sql"))
      await db.exec(readFileSync(new URL(file, sql), "utf8"));
  await db.query("insert into auth.users values ($1)", [ME]);
  await db.exec("set time zone 'UTC'; update households set timezone = 'UTC'");
  await db.query(
    "insert into household_members (household_id, user_id) select id, $1 from households",
    [ME],
  );
  await as("insert into eaters (id, name) values ($1, 'Adult 1')", adult);
  for (const [id, name, aisle] of [
    [chicken, "Chicken", "meat_fish"],
    [carrots, "Carrots", "produce"],
    [salt, "Salt", "spices_sauces"],
  ])
    await as("select save_product($1)", {
      id,
      name,
      aisle,
      pack_g: 500,
      nutrition_source: "missing",
    });
  today = String((await as("select private.today()::text as day"))[0]?.day);
});

beforeEach(async () => {
  await db.exec(
    "delete from shopping_lists; delete from stock_uses; delete from stock_items; delete from planned_meals; delete from recipes",
  );
});

test("typed as one or as many, it is the same food and the same line", async () => {
  await plan("dinner", [[chicken, 300]]);
  await list();
  const add = async (label: string) => {
    const id = randomUUID();
    const [answer] = await as(
      "select add_shopping_item($1, $2) as line",
      id,
      label,
    );
    return { id, line: answer?.line };
  };
  // A saved food: its shop and its place in the kitchen are known.
  const first = await add("carrot");
  assert.equal(first.line, first.id);
  assert.equal((await row(carrots))?.id, first.id);
  assert.equal((await add("Carrots")).line, first.id);
  assert.equal((await add("chickens")).line, (await row(chicken))?.id);
  // Not a food of this household.
  const box = await add("Box");
  assert.equal(box.line, box.id);
  assert.equal((await add("boxes")).line, box.id);
  const other = await add("Boxers");
  assert.equal(other.line, other.id);
});

test("the database and the app agree on one and many, for every starter food", async () => {
  for (const { name } of Object.values(FOODS)) {
    const one = nameOfOne(name);
    const [answer] = await as(
      "select private.is_same_food($1, $2) as same",
      one,
      name,
    );
    assert.equal(answer?.same, true, `${one}, ${name}`);
  }
});

test("I already have this: an amount that is enough stays, however long ago it was counted", async () => {
  await plan("dinner", [[chicken, 400]]);
  await have(chicken, 2000);
  await db.exec(
    "update stock_items set last_seen_at = now() - interval '9 days', counted_at = now() - interval '9 days'",
  );
  await list();
  const asked = await row(chicken);
  assert.equal(asked?.state, "check");
  await as("select answer_check($1, true, $2)", asked?.id, randomUUID());
  assert.deepEqual(await look(chicken), {});
  assert.deepEqual(await stock(chicken), { amount: 2000, unit: "g" });
});

/** What the phone reads about the plan and the kitchen. */
const planAndStock = async () => {
  const uses = (await as(
    `select planned_meal_id as "mealId", date::text as date, slot, dish, recipe_id as "recipeId", product_id as "productId", name, aisle,
            kcal::float8 as kcal, grams::float8 as grams, is_open as "isOpen", is_staple as "isStaple", is_optional as "isOptional", is_side as "isSide"
     from planned_uses`,
  )) as MealUse[];
  const there = (await as(
    `select product_id as "productId", est_g::float8 as "estG", low_g::float8 as "lowG", high_g::float8 as "highG", is_low as "isLow", is_stale as "isStale"
     from stock_amounts`,
  )) as InStock[];
  return { uses, there };
};
/** The worst state of a food among the planned meals, as the app works it out. */
const inTheApp = async (food: string) => {
  const { uses, there } = await planAndStock();
  const states = [...needsByMeal(uses, there).byMeal.values()]
    .flat()
    .flatMap(({ productId, state }) => (productId === food ? [state] : []));
  return states.includes("buy")
    ? "missing"
    : states.includes("maybe")
      ? "check"
      : states.length > 0
        ? "have"
        : undefined;
};
const inTheDatabase = async (food: string) =>
  (
    await as(
      "select state from home_check($1::date[]) where product_id = $2",
      [today],
      food,
    )
  )[0]?.state;

describe("what a dish needs: the app says the same as the list", () => {
  type Stock = { amount?: number; level?: string; is_rough?: boolean };
  const cases: [string, Amount, Amount | null, Stock | null, string][] = [
    ["nothing there", 300, null, null, "missing"],
    ["enough", 300, null, { amount: 300, is_rough: false }, "have"],
    [
      "enough for lunch only",
      300,
      300,
      { amount: 400, is_rough: false },
      "missing",
    ],
    [
      "a little short of both",
      300,
      300,
      { amount: 575, is_rough: false },
      "have",
    ],
    [
      "too short of both",
      300,
      300,
      { amount: 565, is_rough: false },
      "missing",
    ],
    ["enough for both", 300, 300, { amount: 600, is_rough: false }, "have"],
    [
      "a guess that may do",
      300,
      null,
      { amount: 320, is_rough: true },
      "check",
    ],
    [
      "a guess that is too little",
      300,
      null,
      { amount: 150, is_rough: true },
      "missing",
    ],
    ["half a pack", 200, null, { level: "half" }, "check"],
    // One pack of 500 g that nobody counted: half of it is sure, and there may be more than one.
    ["nobody counted, half of it is enough", 250, null, {}, "have"],
    ["nobody counted, all of it is needed", 400, null, {}, "check"],
    ["nobody counted, more than one is needed", 1200, null, {}, "check"],
    ["nobody counted, half of it is enough for both", 120, 120, {}, "have"],
    ["nobody counted, all of it is needed for both", 200, 200, {}, "check"],
    ["used up", 300, null, { amount: 0 }, "missing"],
    ["to taste, never written down", "to taste", null, null, "check"],
    ["nobody knows how much, none there", "open", null, null, "missing"],
  ];
  for (const [name, dinner, lunch, there, state] of cases)
    test(name, async () => {
      await plan("dinner", [[chicken, dinner]]);
      if (lunch !== null) await plan("lunch", [[chicken, lunch]]);
      if (there)
        await as("select set_stock($1)", [
          {
            product_id: chicken,
            location: "fridge",
            unit: there.amount === undefined ? null : "g",
            ...there,
          },
        ]);
      assert.deepEqual(
        [await inTheDatabase(chicken), await inTheApp(chicken)],
        [state, state],
      );
    });

  test("nobody counted, and a meal took some of it", async () => {
    await plan("dinner", [[chicken, 200]]);
    await as("select set_stock($1)", [
      { product_id: chicken, location: "fridge" },
    ]);
    assert.deepEqual(
      [await inTheDatabase(chicken), await inTheApp(chicken)],
      ["have", "have"],
    );
    // 400 g may be left, but only 150 g of them are sure.
    await as("select private.change_stock($1, 'fridge', -100, true)", chicken);
    assert.equal((await stock(chicken))?.amount, 400);
    assert.deepEqual(
      [await inTheDatabase(chicken), await inTheApp(chicken)],
      ["check", "check"],
    );
  });

  test("a guess that the meals used up", async () => {
    await plan("dinner", [[chicken, 100]]);
    await as("select set_stock($1)", [
      { product_id: chicken, location: "fridge" },
    ]);
    assert.deepEqual(
      [await inTheDatabase(chicken), await inTheApp(chicken)],
      ["have", "have"],
    );
    await as("select private.change_stock($1, 'fridge', -2000, true)", chicken);
    assert.equal((await stock(chicken))?.amount, 50);
    assert.deepEqual(
      [await inTheDatabase(chicken), await inTheApp(chicken)],
      ["check", "check"],
    );
  });

  test("a canceled meal takes nothing", async () => {
    await plan("dinner", [[chicken, 300]]);
    await as("update planned_meals set status = 'cancelled'");
    assert.equal(await inTheApp(chicken), undefined);
  });
});

describe("what an item is for: the same before and after the tick", () => {
  /** The meals of the item, and what the tick of the phone would buy. */
  const item = async () => {
    const [found] = await as(
      `select id, product_id as "productId", source, state, need_g::float8 as "needG", bought_g::float8 as "boughtG", pack_g::float8 as "packG",
              amount_open as "amountOpen", checked_at::text as "checkedAt"
       from shopping_lines where closed_at is null and product_id = $1`,
      chicken,
    );
    const line = found as ForTick | undefined;
    if (!line) return undefined;
    const { uses, there } = await planAndStock();
    const meals = mealsFor(line, [today], uses, there);
    return {
      line,
      meals: meals.map(({ slot }) => slot),
      total: tickTotal(line),
    };
  };
  type ForTick = ListItem & Parameters<typeof tickTotal>[0] & { id: string };
  type Case = {
    lunch?: Amount;
    dinner?: Amount;
    /** What set_stock() gets. */
    there?: Row;
    /** As after months. */
    isOld?: boolean;
    isStaple?: boolean;
    hasNoPack?: boolean;
    /** Maybe at home, and somebody says: buy it. */
    isAsked?: boolean;
    /** Somebody wrote it down as well. */
    isTyped?: boolean;
    meals: string[];
  };
  const cases: Record<string, Case> = {
    "none there": { lunch: 300, dinner: 300, meals: ["lunch", "dinner"] },
    "enough for lunch": {
      lunch: 300,
      dinner: 300,
      there: { amount: 300, unit: "g", is_rough: false },
      meals: ["dinner"],
    },
    "a guess that is enough for lunch": {
      lunch: 300,
      dinner: 300,
      there: { amount: 300, unit: "g", is_rough: true },
      meals: ["dinner"],
    },
    "not seen for months": {
      lunch: 300,
      dinner: 300,
      there: { amount: 300, unit: "g", is_rough: false },
      isOld: true,
      meals: ["dinner"],
    },
    "a pinch, bought because somebody asked for it": {
      dinner: "to taste",
      isAsked: true,
      meals: ["dinner"],
    },
    "a pinch of something without a pack size": {
      dinner: "to taste",
      isAsked: true,
      hasNoPack: true,
      meals: ["dinner"],
    },
    "nobody knows how much": { dinner: "open", meals: ["dinner"] },
    "nobody knows how much, and no pack size": {
      dinner: "open",
      hasNoPack: true,
      meals: ["dinner"],
    },
    "a pinch for one, and nobody knows how much for the other": {
      lunch: "to taste",
      dinner: "open",
      meals: ["lunch", "dinner"],
    },
    "300 g for one, and nobody knows how much for the other": {
      lunch: 300,
      dinner: "open",
      meals: ["lunch", "dinner"],
    },
    "one pack that nobody counted, and somebody says it is gone": {
      lunch: 200,
      dinner: 300,
      there: {},
      isAsked: true,
      meals: ["lunch", "dinner"],
    },
    "nobody counted it, no pack size, and it is gone": {
      dinner: 300,
      there: {},
      hasNoPack: true,
      isAsked: true,
      meals: ["dinner"],
    },
    "nobody counted it, and somebody wants more": {
      dinner: 200,
      there: {},
      isTyped: true,
      meals: [],
    },
    "always kept and nearly empty, but enough for dinner": {
      dinner: 50,
      isStaple: true,
      there: { level: "low" },
      meals: [],
    },
    "always kept and nearly empty": {
      dinner: 300,
      isStaple: true,
      there: { level: "low" },
      meals: ["dinner"],
    },
    "typed, and all of it is at home": {
      dinner: 300,
      there: { amount: 400, unit: "g", is_rough: false },
      isTyped: true,
      meals: [],
    },
    "typed, and needed": { dinner: 300, isTyped: true, meals: ["dinner"] },
  };
  for (const [name, c] of Object.entries(cases))
    test(name, async () => {
      await db.query(
        "update products set is_staple = $2, pack_g = $3 where id = $1",
        [chicken, c.isStaple ?? false, c.hasNoPack ? null : 500],
      );
      try {
        if (c.lunch) await plan("lunch", [[chicken, c.lunch]]);
        if (c.dinner) await plan("dinner", [[chicken, c.dinner]]);
        if (c.there)
          await as("select set_stock($1)", [
            { product_id: chicken, location: "fridge", ...c.there },
          ]);
        if (c.isOld)
          await db.exec(
            "update stock_items set last_seen_at = now() - interval '90 days'",
          );
        await list();
        if (c.isTyped)
          await as("select add_shopping_item($1, 'Chicken')", randomUUID());
        if (c.isAsked)
          await as("select answer_check($1, false)", (await item())?.line.id);
        const before = await item();
        assert.deepEqual([before?.line.state, before?.meals], ["buy", c.meals]);
        await as(
          "select check_item($1, true, $2)",
          before?.line.id,
          before?.total,
        );
        const after = await item();
        assert.ok(after?.line.checkedAt);
        assert.deepEqual(after.meals, c.meals);
        // Everything is counted again, as after a meal or a change of the plan.
        await as("select sync_shopping_list()");
        assert.deepEqual((await item())?.meals, c.meals);
      } finally {
        await db.query(
          "update products set is_staple = false, pack_g = 500 where id = $1",
          [chicken],
        );
      }
    });

  test("an item with a day that is not on the list is not for that day", async () => {
    await plan("dinner", [[chicken, 300]]);
    await list();
    const { uses, there } = await planAndStock();
    const line: ForTick = {
      id: "",
      productId: chicken,
      source: "plan",
      state: "buy",
      needG: 300,
      boughtG: 0,
      packG: 500,
      amountOpen: false,
      checkedAt: null,
    };
    assert.equal(mealsFor(line, [today], uses, there).length, 1);
    assert.equal(mealsFor(line, ["2000-01-01"], uses, there).length, 0);
  });
});

describe("freeze the rest, and its Undo", () => {
  const BOUGHT = 5000;
  const everything = async () => ({
    // All but the time of writing.
    stock: await as(
      "select to_jsonb(s) - 'updated_at' as row from stock_items s order by location",
    ),
    item: await as(
      "select need_g, bought_g, frozen_g, checked_at from shopping_items",
    ),
  });
  const places = async () =>
    Object.fromEntries(
      (
        await as("select location, amount::float8 as amount from stock_items")
      ).map(({ location, amount }) => [location, amount]),
    );
  const freeze = (item: unknown, tap: string) =>
    as("select freeze_item($1, $2, $3)", item, BOUGHT - 300, tap);
  const undo = (tap: string) => as("select undo_answer(null, $1)", tap);
  const changed = { code: "P0010" };
  /** A pack much bigger than needed was bought. */
  const buy = async () => {
    await plan("dinner", [[chicken, 300]]);
    await list();
    const id = (await row(chicken))?.id;
    await as("select check_item($1, true, $2)", id, BOUGHT);
    return id;
  };

  test("the stock is exactly as before, and so is the line; both can be sent twice", async () => {
    await as("select set_stock($1)", [
      { product_id: chicken, location: "cupboard", amount: 40, unit: "g" },
    ]);
    // Counted some time ago: that must come back, too.
    await db.exec(
      "update stock_items set last_seen_at = now() - interval '2 days', counted_at = now() - interval '2 days'",
    );
    const item = await buy();
    const before = await everything();
    const tap = randomUUID();
    await freeze(item, tap);
    await freeze(item, tap);
    assert.deepEqual(await places(), { cupboard: 340, freezer: BOUGHT - 300 });
    await undo(tap);
    assert.deepEqual(await everything(), before);
    await undo(tap);
    // Its answer got lost and it is sent once more, after the Undo.
    await freeze(item, tap);
    assert.deepEqual(await everything(), before);
    // Everything can be taken back in turn.
    await as("select check_item($1, false, 0)", item);
    assert.deepEqual(await places(), { cupboard: 40 });
  });

  for (const [what, change] of [
    [
      "counted it",
      () =>
        as("select set_stock($1)", [
          { product_id: chicken, location: "freezer", amount: 900, unit: "g" },
        ]),
    ],
    [
      "took the tick back",
      (item: unknown) => as("select check_item($1, false, 0)", item),
    ],
  ] as [string, (item: unknown) => Promise<unknown>][])
    test(`refused when somebody ${what} since: nothing is written`, async () => {
      const item = await buy();
      const tap = randomUUID();
      await freeze(item, tap);
      await change(item);
      const theirs = await everything();
      await assert.rejects(undo(tap), changed);
      assert.deepEqual(await everything(), theirs);
    });

  test("nothing was frozen: Undo changes nothing", async () => {
    const item = await buy();
    const tap = randomUUID();
    await freeze(item, randomUUID());
    const before = await everything();
    await freeze(item, tap); // is in the freezer already
    await undo(tap);
    assert.deepEqual(await everything(), before);
  });
});

describe("nobody knows how much a recipe takes", () => {
  test("never recorded at home: to buy, without an amount; a pinch of something is still only maybe there", async () => {
    await plan("dinner", [
      [chicken, "open"],
      [salt, "to taste"],
    ]);
    await list();
    const nothing = { need: 0, bought: 0, ticked: false };
    assert.deepEqual(await look(chicken), {
      state: "buy",
      open: true,
      ...nothing,
    });
    assert.deepEqual(await look(salt), {
      state: "check",
      open: false,
      ...nothing,
    });
  });

  test("a tick brings home one usual pack, a guess; an untick takes it back", async () => {
    await plan("dinner", [[chicken, "open"]]);
    await list();
    // As the phone sends it: 0 bought, because the line shows no amount.
    const tick = async (on: boolean) =>
      as("select check_item($1, $2, 0)", (await row(chicken))?.id, on);
    await tick(true);
    await tick(true);
    await as("select sync_shopping_list()");
    assert.deepEqual(await look(chicken), {
      state: "buy",
      need: 0,
      bought: 0,
      open: true,
      ticked: true,
    });
    assert.deepEqual(await stock(chicken), { amount: 500, unit: "g" });
    await tick(false);
    assert.equal((await look(chicken)).ticked, false);
    assert.equal(await stock(chicken), undefined);
  });

  test("some is at home: asked once per list, and an answer can be taken back", async () => {
    await plan("dinner", [[chicken, "open"]]);
    await have(chicken, 300);
    await list();
    const asked = {
      state: "check",
      need: 0,
      bought: 0,
      open: true,
      ticked: false,
    };
    assert.deepEqual(await look(chicken), asked);
    const tap = randomUUID();
    await as(
      "select answer_check($1, true, $2)",
      (await row(chicken))?.id,
      tap,
    );
    await as("select sync_shopping_list()");
    assert.deepEqual(await look(chicken), {});
    assert.deepEqual(await stock(chicken), { amount: 300, unit: "g" });
    await as("select undo_answer(null, $1)", tap);
    assert.deepEqual(await look(chicken), asked);
    await as(
      "select answer_check($1, false, $2)",
      (await row(chicken))?.id,
      randomUUID(),
    );
    assert.equal((await look(chicken)).state, "buy");
  });

  test("another dish needs an amount of it: that amount, marked as not all", async () => {
    await plan("lunch", [[carrots, 300]]);
    await plan("dinner", [[carrots, "open"]]);
    await list();
    const { need, open } = await look(carrots);
    assert.deepEqual({ need, open }, { need: 300, open: true });
  });

  test("the mark goes when somebody says how much, or when nobody eats the dish", async () => {
    const { part } = await plan("dinner", [[chicken, "open"]]);
    await have(chicken, 300);
    await list();
    await as(
      "update recipe_ingredients set grams = 80, quantity = 80, unit = 'g', amount_open = false where component_id = $1",
      part,
    );
    await as("select sync_shopping_list()");
    assert.deepEqual(await look(chicken), {});
    await as(
      "update recipe_ingredients set grams = null, quantity = null, unit = 'to_taste', amount_open = true where component_id = $1",
      part,
    );
    await as("select sync_shopping_list()");
    assert.equal((await look(chicken)).open, true);
    await as("update planned_meals set status = 'cancelled'");
    await as("select sync_shopping_list()");
    assert.deepEqual(await look(chicken), {});
  });
});
