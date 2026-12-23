// Changing, taking back and resizing planned meals, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";
import type { PlannedMealInput, SetupEater } from "../../src/domain/plan.ts";
import { mealJson, setupJson } from "../../src/domain/rpc.ts";

const ME = randomUUID();
const A = randomUUID();
const B = randomUUID();
const C = randomUUID();
const PEOPLE = [A, B, C];
const FOOD = [randomUUID(), randomUUID()] as const;
const RECIPE = randomUUID();
const OTHER_RECIPE = randomUUID();
const PARTS = [randomUUID(), randomUUID()] as const;
const OTHER_PARTS = [randomUUID(), randomUUID()] as const;
/** Cooked grams on the plates, per part, for A, B and C. */
const PLATES = [
  [250, 330, 180],
  [100, 100, 100],
] as const;

let db: PGlite;
/** One call as the signed-in account, like the app does it. */
const call = async (sql: string, params: unknown[] = []): Promise<unknown> => {
  let result: unknown;
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: ME, role: "authenticated" }),
    ]);
    await tx.query("set local role authenticated");
    result = (await tx.query<{ r: unknown }>(`select ${sql} as r`, params))
      .rows[0]?.r;
  });
  return result;
};
const rows = async (sql: string, params: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(sql, params)).rows;
const day = async (n: number) =>
  String((await rows(`select (current_date + ${n})::text as d`))[0]?.d);

/** A meal in which 1 g cooked is 1 g raw, so that amounts are easy to follow. `more` = grams per part cooked for a leftover meal. */
const meal = (
  date: string,
  slot: PlannedMealInput["slot"],
  o: {
    id?: string;
    who?: string[];
    leftoverOf?: string;
    more?: number[];
    recipe?: string;
    factor?: number;
  } = {},
): PlannedMealInput => {
  const who = o.who ?? PEOPLE;
  const recipe = o.recipe ?? RECIPE;
  const portions = PLATES.flatMap((plates, position) =>
    PEOPLE.flatMap((eaterId, i) =>
      who.includes(eaterId)
        ? [
            {
              position,
              eaterId,
              grams: (plates[i] ?? 0) * (o.factor ?? 1),
              isLocked: false,
            },
          ]
        : [],
    ),
  );
  return {
    id: o.id ?? randomUUID(),
    date,
    slot,
    recipeId: recipe,
    title: recipe === RECIPE ? "First dish" : "Second dish",
    leftoverOf: o.leftoverOf ?? null,
    isPinned: false,
    extraServings: 0,
    expected: null,
    eaters: PEOPLE.map((eaterId) => ({
      eaterId,
      status: who.includes(eaterId) ? "eating" : "away",
      estimate: null,
    })),
    components: PLATES.map((_, position) => {
      const cookedG =
        portions
          .filter((p) => p.position === position)
          .reduce((sum, p) => sum + p.grams, 0) + (o.more?.[position] ?? 0);
      return {
        recipeComponentId:
          (recipe === RECIPE ? PARTS : OTHER_PARTS)[position] ?? "",
        position,
        name: `Part ${position + 1}`,
        role: position === 0 ? "mixed" : "veg",
        batchFactor: cookedG / 1000,
        cookedG,
        cookedGMeasured: false,
        kcal: 100,
        proteinG: 10,
        carbsG: 10,
        fatG: 2,
        fiberG: 0,
        fiberPartial: false,
        missingCount: 0,
      };
    }),
    portions,
    boosters: [],
  };
};
const seen = (
  m: PlannedMealInput,
  eating: string[] | null = m.eaters.flatMap((e) =>
    e.status === "eating" ? [e.eaterId] : [],
  ),
) => ({
  id: m.id,
  recipe_id: m.recipeId,
  title: m.title,
  date: m.date,
  slot: m.slot,
  status: "planned",
  ...(eating && { eating }),
});
const json = (m: PlannedMealInput, expected?: ReturnType<typeof seen>) => ({
  ...Object(mealJson(m)),
  expected: expected ?? null,
});
const save = async (...meals: PlannedMealInput[]) =>
  assert.equal(
    await call("save_plan($1)", [JSON.stringify(meals.map((m) => json(m)))]),
    "saved",
  );
const leave = (m: PlannedMealInput, eater: string) =>
  call("cancel_for_eater($1, $2, $3)", [
    m.id,
    JSON.stringify(seen(m, null)),
    eater,
  ]);
const remove = (...meals: ReturnType<typeof seen>[]) =>
  call("remove_meals($1)", [JSON.stringify(meals)]);

/** Cooked grams per part, and every plate. */
const cooked = async (id: string) =>
  Object.fromEntries(
    (
      await rows(
        "select position, cooked_g::float as g from planned_components where planned_meal_id = $1 order by 1",
        [id],
      )
    ).map((r) => [Number(r.position), Number(r.g)]),
  );
const plates = async (id: string, eater: string) =>
  (
    await rows(
      `select o.grams::float as g from portions o join planned_components c on c.id = o.planned_component_id
       where o.planned_meal_id = $1 and o.eater_id = $2 order by c.position`,
      [id, eater],
    )
  ).map((r) => Number(r.g));
const status = async (id: string) =>
  (await rows("select status from planned_meals where id = $1", [id]))[0]
    ?.status ?? "gone";
const who = async (id: string) =>
  (
    await rows(
      "select eater_id from planned_meal_eaters where planned_meal_id = $1 and status = 'eating'",
      [id],
    )
  ).map((r) => r.eater_id);
/** Grams on the open shopping list, per food. */
const list = async () =>
  Object.fromEntries(
    (
      await rows(
        "select product_id, need_g::float as g from shopping_items i join shopping_lists l on l.id = i.list_id where l.closed_at is null",
      )
    ).map((r) => [r.product_id === FOOD[0] ? "first" : "second", Number(r.g)]),
  );
const everything = async () =>
  JSON.stringify([
    await rows(
      "select id, date, slot, recipe_id, status, leftover_of from planned_meals order by id",
    ),
    await rows(
      "select planned_meal_id, position, cooked_g from planned_components order by 1, 2",
    ),
    await rows(
      "select planned_meal_id, eater_id, grams from portions order by 1, 2, 3",
    ),
    await list(),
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
  const people: SetupEater[] = PEOPLE.map((id, i) => ({
    id,
    name: ["Adult 1", "Adult 2", "Teen"][i] ?? "",
    isMe: i === 0,
    targetMode: i === 2 ? "floor" : "range",
    target: null,
    usuallyAway: [],
  }));
  assert.equal(
    await call("setup_eaters($1)", [JSON.stringify(setupJson(people))]),
    "created",
  );
  for (const [i, id] of FOOD.entries())
    await call("save_product($1)", [
      JSON.stringify({
        id,
        name: `Food ${i + 1}`,
        aisle: "other",
        food_group: "other",
        location: "cupboard",
        nutrition_source: "missing",
        usable_fraction: 1,
        measures: [],
      }),
    ]);
  for (const [recipe, parts] of [
    [RECIPE, PARTS],
    [OTHER_RECIPE, OTHER_PARTS],
  ] as const)
    await call("save_recipe($1)", [
      JSON.stringify({
        id: recipe,
        title: recipe === RECIPE ? "First dish" : "Second dish",
        servings: 4,
        slots: ["lunch", "dinner"],
        tags: [],
        steps: [],
        components: parts.map((id, i) => ({
          id,
          name: `Part ${i + 1}`,
          role: i === 0 ? "mixed" : "veg",
          cooked_weight_g: null,
          ingredients: [{ product_id: FOOD[i], grams: 1000, unit: "g" }],
        })),
      }),
    ]);
  const stored = await rows(
    "select id from recipe_components order by recipe_id, position",
  );
  assert.deepEqual(
    new Set(stored.map((r) => r.id)),
    new Set([...PARTS, ...OTHER_PARTS]),
  );
});
beforeEach(() =>
  db.exec(
    "delete from intake_meals; delete from planned_meals; delete from shopping_lists; delete from stock_items",
  ),
);

describe("people leave a dinner one after the other", () => {
  for (const [last, others] of [
    [0, [1, 2]],
    [1, [2, 0]],
    [2, [0, 1]],
  ] as const)
    test(`number ${last + 1} is the last one: every part is still there, and just that plate is cooked and bought`, async () => {
      const m = meal(await day(1), "dinner");
      const stays = PEOPLE[last] ?? "";
      const plate = [PLATES[0][last], PLATES[1][last]];
      await save(m);
      await call("create_shopping_list($1)", [[m.date]]);
      assert.deepEqual(await list(), { first: 760, second: 300 });
      for (const i of others)
        assert.equal(await leave(m, PEOPLE[i] ?? ""), "cancelled");
      assert.equal(await status(m.id), "planned");
      assert.deepEqual(await cooked(m.id), { 0: plate[0], 1: plate[1] });
      assert.deepEqual(await plates(m.id, stays), plate);
      assert.deepEqual(await list(), { first: plate[0], second: plate[1] });
      // The answer got lost and the phone asks again: nothing more happens.
      assert.equal(await leave(m, PEOPLE[others[1]] ?? ""), "cancelled");
      assert.deepEqual(await plates(m.id, stays), plate);

      assert.equal(await leave(m, stays), "cancelled");
      assert.equal(await status(m.id), "cancelled");
      assert.deepEqual(await list(), {});
    });

  test("a part only one person was having goes with them", async () => {
    const m = meal(await day(1), "dinner");
    m.portions = m.portions.filter((p) => p.position === 0 || p.eaterId === A);
    const side = m.components[1];
    assert.ok(side);
    side.cookedG = 100;
    side.batchFactor = 0.1;
    await save(m);
    await leave(m, A);
    assert.deepEqual(await cooked(m.id), { 0: 510 });
  });

  test("a weighed pot keeps its weight", async () => {
    const m = meal(await day(0), "dinner");
    await save(m);
    const [part] = await rows(
      "select id from planned_components where planned_meal_id = $1 and position = 0",
      [m.id],
    );
    await call("weigh_component($1, 1520)", [part?.id]);
    await leave(m, A);
    await leave(m, B);
    assert.deepEqual(await cooked(m.id), { 0: 1520, 1: 100 });
    assert.deepEqual(await plates(m.id, C), [360, 100]);
  });

  test("leaving a lunch of leftovers makes the dinner it comes from smaller, but never smaller than its plates", async () => {
    const dinner = meal(await day(1), "dinner", { more: [760, 300] });
    const lunch = meal(await day(2), "lunch", { leftoverOf: dinner.id });
    await save(dinner, lunch);
    await call("create_shopping_list($1)", [[dinner.date, lunch.date]]);
    assert.deepEqual(await list(), { first: 1520, second: 600 });
    await leave(lunch, B);
    assert.deepEqual(await cooked(dinner.id), { 0: 1190, 1: 500 });
    assert.deepEqual(await cooked(lunch.id), { 0: 430, 1: 200 });
    assert.deepEqual(await plates(dinner.id, B), [330, 100]);
    await leave(lunch, A);
    await leave(lunch, C);
    assert.deepEqual(await cooked(dinner.id), { 0: 760, 1: 300 });
    assert.deepEqual(await list(), { first: 760, second: 300 });
  });
});

test("another dish for a lunch of leftovers makes the dinner smaller, whichever function writes it", async () => {
  for (const how of ["save_plan", "replace_meal"]) {
    await db.exec("delete from planned_meals");
    const dinner = meal(await day(1), "dinner", { more: [760, 300] });
    const lunch = meal(await day(2), "lunch", { leftoverOf: dinner.id });
    await save(dinner, lunch);
    const other = json(
      meal(lunch.date, "lunch", { id: lunch.id, recipe: OTHER_RECIPE }),
      seen(lunch),
    );
    if (how === "save_plan")
      await call("save_plan($1)", [JSON.stringify([other])]);
    else
      await call("replace_meal($1, $2)", [
        JSON.stringify(seen(lunch)),
        JSON.stringify(other),
      ]);
    assert.deepEqual(await cooked(dinner.id), { 0: 760, 1: 300 }, how);
    assert.deepEqual(await cooked(lunch.id), { 0: 760, 1: 300 }, how);
  }
});

describe("both phones change who eats", () => {
  test("a plan made before somebody left does not bring them back; one made after does", async () => {
    const m = meal(await day(1), "dinner");
    await save(m);
    const before = seen(m);
    await leave(m, C);
    const stored = await everything();
    const same = json({ ...m, eaters: m.eaters }, before);
    const other = json(
      meal(m.date, "dinner", { id: m.id, recipe: OTHER_RECIPE }),
      before,
    );
    for (const plan of [same, other])
      assert.equal(
        await call("save_plan($1)", [JSON.stringify([plan])]),
        "changed_by_someone_else",
      );
    for (const [plan, answer] of [
      [same, "already"],
      [other, "changed_by_someone_else"],
    ])
      assert.equal(
        await call("replace_meal($1, $2)", [
          JSON.stringify(before),
          JSON.stringify(plan),
        ]),
        answer,
      );
    assert.equal(await everything(), stored);
    const now = seen(m, [A, B]);
    assert.equal(
      await call("save_plan($1)", [JSON.stringify([json(m, now)])]),
      "saved",
    );
    assert.deepEqual(new Set(await who(m.id)), new Set(PEOPLE));
  });

  test("the same tap sent twice is fine", async () => {
    const m = meal(await day(1), "dinner", { who: [A, B] });
    await save(m);
    const back = json(meal(m.date, "dinner", { id: m.id }), seen(m));
    const other = json(
      meal(m.date, "dinner", { id: m.id, recipe: OTHER_RECIPE }),
      seen(meal(m.date, "dinner", { id: m.id })),
    );
    for (let i = 0; i < 2; i++)
      assert.equal(
        await call("save_plan($1)", [JSON.stringify([back])]),
        "saved",
      );
    for (const answer of ["replaced", "already"])
      assert.equal(
        await call("replace_meal($1, $2)", [
          JSON.stringify(other.expected),
          JSON.stringify(other),
        ]),
        answer,
      );
  });
});

describe("taking back new meals", () => {
  test("all of them go, and the open list keeps no food for them, only what was bought", async () => {
    const [today, one, two] = [await day(0), await day(1), await day(2)];
    const stays = meal(today, "dinner");
    const added = [meal(one, "dinner"), meal(two, "dinner")];
    await save(stays);
    await save(...added);
    await call("create_shopping_list($1)", [[today, one, two]]);
    assert.deepEqual(await list(), { first: 2280, second: 900 });
    for (let i = 0; i < 2; i++)
      assert.equal(await remove(...added.map((m) => seen(m))), "removed");
    assert.deepEqual(await list(), { first: 760, second: 300 });
    assert.equal(await status(stays.id), "planned");
    assert.equal(await remove(seen(stays)), "removed");
    assert.deepEqual(await list(), {});
  });

  test("food bought for them stays on the list as bought, and at home", async () => {
    const m = meal(await day(1), "dinner");
    await save(m);
    await call("create_shopping_list($1)", [[m.date]]);
    const [item] = await rows(
      "select id from shopping_items where product_id = $1",
      [FOOD[0]],
    );
    await call("check_item($1, true)", [item?.id]);
    assert.equal(await remove(seen(m)), "removed");
    assert.deepEqual(
      await rows(
        "select product_id, checked_at is not null as bought, need_g = bought_g as nothing_more from shopping_items",
      ),
      [{ product_id: FOOD[0], bought: true, nothing_more: true }],
    );
    const [stock] = await rows(
      "select est_g::float as g from stock_amounts where product_id = $1",
      [FOOD[0]],
    );
    assert.ok(Number(stock?.g) >= 760);
  });

  const changes: [string, string, (m: PlannedMealInput) => Promise<unknown>][] =
    [
      ["somebody left", "changed_by_someone_else", (m) => leave(m, A)],
      [
        "another dish",
        "changed_by_someone_else",
        (m) =>
          call("replace_meal($1, $2)", [
            JSON.stringify(seen(m)),
            JSON.stringify(
              json(meal(m.date, m.slot, { id: m.id, recipe: OTHER_RECIPE })),
            ),
          ]),
      ],
      [
        "canceled",
        "cancelled",
        (m) =>
          call("cancel_meal($1, $2)", [m.id, JSON.stringify(seen(m, null))]),
      ],
      [
        "eaten",
        "already_eaten",
        (m) =>
          call("confirm_meal($1, $2)", [m.id, JSON.stringify(seen(m, null))]),
      ],
      [
        "somebody said they ate nothing",
        "already_eaten",
        (m) =>
          call("record_intake($1, $2, $3)", [
            m.id,
            JSON.stringify(seen(m, null)),
            JSON.stringify([{ eater_id: A, status: "skipped", items: [] }]),
          ]),
      ],
      [
        "weighed",
        "changed_by_someone_else",
        async (m) =>
          call("weigh_component($1, 800)", [
            (
              await rows(
                "select id from planned_components where planned_meal_id = $1 and position = 0",
                [m.id],
              )
            )[0]?.id,
          ]),
      ],
      [
        "a portion set by hand",
        "changed_by_someone_else",
        (m) =>
          db.query(
            "update portions set is_locked = true where planned_meal_id = $1 and eater_id = $2",
            [m.id, A],
          ),
      ],
      [
        "its leftovers are planned",
        "changed_by_someone_else",
        async (m) =>
          save(meal(await day(1), "breakfast", { leftoverOf: m.id, who: [A] })),
      ],
    ];
  for (const [name, answer, change] of changes)
    test(`${name}: nothing is taken back, not even the others`, async () => {
      const today = await day(0);
      const added = [meal(today, "lunch"), meal(today, "dinner")];
      const [, touched] = added;
      assert.ok(touched);
      await save(...added);
      await change(touched);
      const stored = await everything();
      assert.equal(await remove(...added.map((m) => seen(m))), answer);
      assert.equal(await everything(), stored);
    });

  test("a dinner goes together with the lunch that eats its leftovers; the lunch alone makes the dinner smaller", async () => {
    const dinner = meal(await day(1), "dinner", { more: [760, 300] });
    const lunch = meal(await day(2), "lunch", { leftoverOf: dinner.id });
    await save(dinner, lunch);
    assert.equal(await remove(seen(lunch)), "removed");
    assert.deepEqual(await cooked(dinner.id), { 0: 760, 1: 300 });
    await save({ ...lunch, leftoverOf: null });
    assert.equal(await remove(seen(lunch), seen(dinner)), "removed");
    assert.equal(await status(dinner.id), "gone");
  });
});

describe("new portions for planned meals", () => {
  const resize = (...meals: ReturnType<typeof json>[]) =>
    call("resize_meals($1)", [JSON.stringify(meals)]);
  const bigger = (m: PlannedMealInput) => {
    const { portions, components } = meal(m.date, m.slot, {
      who: m.eaters.flatMap((e) => (e.status === "eating" ? [e.eaterId] : [])),
      factor: 2,
    });
    return json({ ...m, portions, components }, seen(m));
  };

  test("plates, the amount to cook and the open list follow; twice is harmless", async () => {
    const m = meal(await day(1), "dinner", { who: [A, C] });
    await save(m);
    await call("create_shopping_list($1)", [[m.date]]);
    for (let i = 0; i < 2; i++) {
      assert.equal(await resize(bigger(m)), "saved");
      assert.deepEqual(await cooked(m.id), { 0: 860, 1: 400 });
      assert.deepEqual(await plates(m.id, A), [500, 200]);
      assert.deepEqual(await list(), { first: 860, second: 400 });
    }
    assert.deepEqual(new Set(await who(m.id)), new Set([A, C]));
  });

  const fresh = async () => [
    meal(await day(1), "lunch"),
    meal(await day(1), "dinner"),
  ];
  const changes: [string, (m: PlannedMealInput) => Promise<unknown>][] = [
    ["somebody left", (m) => leave(m, B)],
    ["the meal is gone", (m) => remove(seen(m))],
    [
      "the pot was weighed",
      async (m) =>
        call("weigh_component($1, 800)", [
          (
            await rows(
              "select id from planned_components where planned_meal_id = $1 and position = 0",
              [m.id],
            )
          )[0]?.id,
        ]),
    ],
    [
      "a portion was set by hand",
      (m) =>
        db.query(
          "update portions set is_locked = true where planned_meal_id = $1",
          [m.id],
        ),
    ],
    [
      "everybody eats out",
      (m) => call("cancel_meal($1, $2)", [m.id, JSON.stringify(seen(m, null))]),
    ],
  ];
  for (const [name, change] of changes)
    test(`${name} a moment before: nothing is written, the other meal neither`, async () => {
      const meals = await fresh();
      const [, touched] = meals;
      assert.ok(touched);
      await save(...meals);
      await change(touched);
      const stored = await everything();
      assert.notEqual(await resize(...meals.map(bigger)), "saved");
      assert.equal(await everything(), stored);
    });
});
