// Changing, taking back and resizing planned meals, and two phones that change the same meal, on every migration in a throwaway Postgres 17. Run: pnpm test:db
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

/** One phone: it knows its own changes, and what it saw when it last loaded the meals. */
const phone = () => {
  const mine: string[] = [];
  const marks = new Map<string, unknown>();
  const said = new Map<string, unknown>();
  const at = (m: PlannedMealInput, eater: string) =>
    said.get(`${m.id} ${eater}`) ?? null;
  return {
    load: async () => {
      marks.clear();
      said.clear();
      for (const r of await rows("select id, last_change from planned_meals"))
        marks.set(String(r.id), r.last_change);
      for (const r of await rows(
        "select planned_meal_id, eater_id, last_change from intake_meals",
      ))
        said.set(`${r.planned_meal_id} ${r.eater_id}`, r.last_change);
    },
    /** `meals` = those this change may touch. The same change twice, as after a lost answer. */
    change: async (meals: PlannedMealInput[], ...steps: object[]) => {
      const id = randomUUID();
      const send = () =>
        call("change_meal($1, $2, $3, $4)", [
          id,
          mine,
          JSON.stringify(
            meals.map((m) => ({ ...seen(m), change: marks.get(m.id) })),
          ),
          JSON.stringify(steps),
        ]);
      const answer = await send();
      assert.equal(await send(), answer, "sent again");
      mine.push(id);
      return answer;
    },
    /** What one person ate, as a record of their own. */
    said: (
      m: PlannedMealInput,
      eater: string,
      status: "changed" | "skipped" | "as_planned" | null,
      grams = 100,
    ) => ({
      do: status ? "record" : "forget",
      meal_id: m.id,
      expected: seen(m, null),
      change: marks.get(m.id),
      was: at(m, eater),
      entries: [
        {
          eater_id: eater,
          ...(status && {
            status,
            items:
              status === "changed"
                ? [
                    {
                      position: 0,
                      grams,
                      of: PLATES[0][PEOPLE.map(String).indexOf(eater)],
                    },
                  ]
                : [],
          }),
        },
      ],
    }),
  };
};
/** The meals with everything on them, records and stock included. */
const all = async () =>
  JSON.stringify([
    await everything(),
    await rows(
      "select planned_meal_id, position, cooked_g_measured, batch_factor from planned_components order by 1, 2",
    ),
    await rows(
      "select planned_meal_id, eater_id, status from planned_meal_eaters order by 1, 2",
    ),
    await rows(
      "select m.eater_id, m.date, m.slot, m.status, m.title, i.position, i.name, i.grams from intake_meals m left join intake_items i on i.intake_meal_id = m.id order by 1, 2, 3, 6",
    ),
    await rows(
      "select product_id, location, amount from stock_items order by 1, 2",
    ),
  ]);
const ate = async (m: PlannedMealInput) =>
  Object.fromEntries(
    (
      await rows(
        "select r.eater_id, r.status, i.grams::float as g from intake_meals r left join intake_items i on i.intake_meal_id = r.id where r.planned_meal_id = $1",
        [m.id],
      )
    ).map((r) => [
      ["A", "B", "C"][PEOPLE.map(String).indexOf(String(r.eater_id))],
      r.g === null ? r.status : Number(r.g),
    ]),
  );
const weigh = async (m: PlannedMealInput, position: number, grams: number) =>
  call(
    "weigh_component((select id from public.planned_components where planned_meal_id = $1 and position = $2), $3, false)",
    [m.id, position, grams],
  );

describe("two phones change the same meal", () => {
  const dinner = async () => {
    const m = meal(await day(1), "dinner");
    await save(m);
    return m;
  };
  const other = (m: PlannedMealInput) =>
    meal(m.date, m.slot, { id: m.id, recipe: OTHER_RECIPE });
  const replace = (m: PlannedMealInput) => ({
    do: "replace",
    expected: seen(m),
    meal: json(other(m)),
  });
  const cancel = (m: PlannedMealInput) => ({
    do: "cancel",
    meal_id: m.id,
    expected: seen(m, null),
  });
  const leaving = (m: PlannedMealInput) => ({
    do: "leave",
    meal_id: m.id,
    expected: seen(m, null),
    eater_id: C,
    estimate: null,
  });
  const back = (m: PlannedMealInput, now = m) => ({
    do: "save",
    meals: [json(m, seen(now))],
  });

  /** Counts the food, or only looks how much there is. */
  const stock = async (set?: number) => {
    if (set !== undefined)
      await rows(
        "insert into stock_items (household_id, product_id, location, amount, unit, counted_at) select id, $1, 'cupboard', $2, 'g', clock_timestamp() from households on conflict (product_id, location) do update set amount = excluded.amount, counted_at = excluded.counted_at",
        [FOOD[0], set],
      );
    return Number((await rows("select amount from stock_items"))[0]?.amount);
  };
  const aside = (m: PlannedMealInput, eater: string) => ({
    do: "aside",
    meal_id: m.id,
    expected: seen(m, null),
    entries: [{ eater_id: eater }],
  });

  for (const [name, step] of [
    ["another dish", replace],
    ["everybody eats out", cancel],
    ["one person eats out", leaving],
    ["the whole meal", back],
  ] as const)
    test(`a pot weighed on the other phone: ${name} is refused until the screen shows it`, async () => {
      const m = await dinner();
      const old = phone();
      await old.load();
      await weigh(m, 0, 900);
      const before = await all();
      assert.equal(await old.change([m], step(m)), "changed_by_someone_else");
      assert.equal(await all(), before);
      await old.load();
      assert.equal(await old.change([m], step(m)), "saved");
    });

  test("Undo takes back the own change, but not over a pot that was weighed since", async () => {
    const m = await dinner();
    const before = await all();
    const first = phone();
    await first.load();
    assert.equal(await first.change([m], replace(m)), "saved");
    assert.notEqual(await all(), before);
    assert.equal(await first.change([m], back(m, other(m))), "saved");
    assert.equal(await all(), before);

    assert.equal(await first.change([m], replace(m)), "saved");
    await weigh(m, 1, 500);
    const weighed = await all();
    assert.equal(
      await first.change([m], back(m, other(m))),
      "changed_by_someone_else",
    );
    assert.equal(await all(), weighed);
  });

  test("a pot weighed for a linked meal counts too: the dinner is not made smaller by an old screen", async () => {
    const source = meal(await day(1), "dinner", { more: [760, 300] });
    const lunch = meal(await day(2), "lunch", { leftoverOf: source.id });
    await save(source, lunch);
    const old = phone();
    await old.load();
    await weigh(source, 0, 1300);
    const before = await all();
    assert.equal(
      await old.change([lunch, source], replace(lunch)),
      "changed_by_someone_else",
    );
    assert.equal(await all(), before);
  });

  test("two people say at the same moment what each of them ate: both are kept", async () => {
    const m = await dinner();
    const [one, two] = [phone(), phone()];
    await one.load();
    await two.load();
    assert.equal(await one.change([], one.said(m, A, "changed", 70)), "saved");
    assert.equal(await two.change([], two.said(m, B, "skipped")), "saved");
    assert.deepEqual(await ate(m), { A: 70, B: "skipped" });
    assert.equal(await status(m.id), "cooked");
    // The second phone has not seen the first record. Its next change of the whole meal must not go over it.
    const before = await all();
    assert.equal(await two.change([m], replace(m)), "already_eaten");
    assert.equal(await all(), before);
    // Its own record it may change and take back at once.
    assert.equal(await two.change([], two.said(m, B, "changed", 50)), "saved");
    assert.equal(await two.change([], two.said(m, B, null)), "saved");
    assert.deepEqual(await ate(m), { A: 70 });
  });

  test("a record from an old screen is fine, but it does not hide what that screen has not seen", async () => {
    const m = await dinner();
    const old = phone();
    await old.load();
    await weigh(m, 0, 900);
    assert.equal(await old.change([], old.said(m, A, "skipped")), "saved");
    const before = await all();
    assert.equal(await old.change([m], back(m)), "changed_by_someone_else");
    assert.equal(await all(), before);
  });

  test("Undo and an old screen leave a newer record of the other phone alone", async () => {
    const m = await dinner();
    const [one, two] = [phone(), phone()];
    await one.load();
    assert.equal(await one.change([], one.said(m, A, "changed", 70)), "saved");
    await two.load();
    assert.equal(await two.change([], two.said(m, A, "changed", 200)), "saved");
    const before = await all();
    for (const status of [null, "skipped", "changed"] as const)
      assert.equal(
        await one.change([], one.said(m, A, status)),
        "changed_by_someone_else",
        String(status),
      );
    assert.equal(await all(), before);
  });

  test("the last record goes: the dinner is a plan again and its food is back", async () => {
    const m = await dinner();
    await db.query(
      "insert into stock_items (household_id, product_id, location, amount, unit, counted_at) select id, $1, 'cupboard', 5000, 'g', now() - interval '1 day' from households",
      [FOOD[0]],
    );
    const left = async () =>
      Number((await rows("select amount from stock_items"))[0]?.amount);
    const one = phone();
    await one.load();
    assert.equal(await one.change([], one.said(m, A, "changed", 70)), "saved");
    assert.equal(await status(m.id), "cooked");
    assert.equal(await left(), 5000 - 760);
    assert.equal(await one.change([], one.said(m, A, null)), "saved");
    assert.equal(await status(m.id), "planned");
    assert.equal(await left(), 5000);
    assert.deepEqual(await ate(m), {});
  });

  test("all steps or none: if the last one is refused, the first ones are taken back", async () => {
    const m = await dinner();
    const one = phone();
    await one.load();
    assert.equal(await one.change([], one.said(m, A, "changed", 70)), "saved");
    const before = await all();
    const records = (eater: string) => ({
      do: "record",
      meal_id: m.id,
      expected: seen(other(m), null),
      entries: [
        {
          eater_id: eater,
          status: "changed",
          items: [{ position: 0, grams: 9 }],
        },
      ],
    });
    const forget = {
      do: "forget",
      meal_id: m.id,
      expected: seen(m, null),
      entries: [{ eater_id: A }],
    };
    // Nobody can eat a part that this dish does not have.
    const bad = {
      ...records(B),
      entries: [
        { eater_id: B, status: "changed", items: [{ position: 7, grams: 9 }] },
      ],
    };
    assert.equal(
      await one.change([m], forget, replace(m), records(A), bad),
      "changed_by_someone_else",
    );
    assert.equal(await all(), before);
    assert.equal(
      await one.change([m], forget, replace(m), records(A)),
      "saved",
    );
    assert.deepEqual(await ate(m), { A: 9 });
    assert.equal(await status(m.id), "cooked");
  });

  test("new meals go away again, a dish that is not liked comes back; twice is fine", async () => {
    const m = meal(await day(3), "dinner");
    const one = phone();
    assert.equal(
      await one.change([], { do: "save", meals: [json(m)] }),
      "saved",
    );
    const id = randomUUID();
    assert.equal(
      await one.change([m], replace(m), {
        do: "dislike",
        id,
        eater_id: A,
        recipe_id: RECIPE,
        from_date: m.date,
        until_date: m.date,
      }),
      "saved",
    );
    assert.equal((await rows("select 1 from reactions")).length, 1);
    assert.equal(
      await one.change([m], back(m, other(m)), { do: "undislike", id }),
      "saved",
    );
    assert.equal((await rows("select 1 from reactions")).length, 0);
    assert.equal(
      await one.change([], { do: "remove", meals: [seen(m)] }),
      "saved",
    );
    assert.equal(await status(m.id), "gone");
  });

  test("what changes nothing on the screen does not get in the way: a day that ends, food that is counted", async () => {
    const m = meal(await day(-1), "dinner");
    await save(m);
    await rows("update planned_meals set is_settled = false");
    const one = phone();
    await one.load();
    assert.equal(await call("settle_past_meals()"), 1);
    assert.equal(await one.change([m], replace(m)), "saved");
  });

  test("a new meal that arrives a second time does not go over what the other phone did meanwhile", async () => {
    const m = meal(await day(3), "dinner");
    const id = randomUUID();
    const send = () =>
      call("change_meal($1, '{}', '[]', $2)", [
        id,
        JSON.stringify([{ do: "save", meals: [json(m)] }]),
      ]);
    assert.equal(await send(), "saved");
    const other = phone();
    await other.load();
    assert.equal(await other.change([m], leaving(m)), "saved");
    const before = await all();
    assert.equal(await send(), "changed_by_someone_else");
    assert.equal(await all(), before);
    // The same for every other step that names a meal nobody looked at.
    for (const step of [
      cancel(m),
      leaving(m),
      replace(m),
      { do: "remove", meals: [seen(m, [A, B])] },
      { ...other.said(m, A, "skipped"), change: undefined },
    ])
      assert.equal(await phone().change([], step), "changed_by_someone_else");
    assert.equal(
      await call("change_meal($1, array[null]::uuid[], '[]', $2)", [
        randomUUID(),
        JSON.stringify([cancel(m)]),
      ]),
      "changed_by_someone_else",
    );
    assert.equal(await all(), before);
  });

  test("records that stay are put aside, not written again: the same rows, also when their part is gone from the recipe", async () => {
    const m = await dinner();
    const one = phone();
    await one.load();
    assert.equal(await one.change([], one.said(m, C, "changed", 70)), "saved");
    await rows(
      "update intake_meals set created_at = now() - interval '3 hours'",
    );
    await rows("update intake_items set name = 'Not in the recipe any more'");
    const record = () =>
      rows(
        "select r.id, r.created_at, r.status, i.id as item, i.name, i.grams, i.kcal from intake_meals r join intake_items i on i.intake_meal_id = r.id",
      );
    const before = await record();
    await one.load();
    const aside = {
      do: "aside",
      meal_id: m.id,
      expected: seen(m, null),
      entries: [{ eater_id: C }],
    };
    const out = { ...leaving(m), eater_id: A };
    assert.equal(await one.change([m], aside, out), "saved");
    assert.deepEqual(await record(), before);
    assert.equal(await status(m.id), "cooked");
    assert.deepEqual((await who(m.id)).sort(), [B, C].sort());
    // Whoever has a record of the dish cannot be out at the same time: then nothing is written.
    await one.load();
    const still = await all();
    assert.equal(
      await one.change([m], aside, leaving(m)),
      "changed_by_someone_else",
    );
    assert.equal(await all(), still);
  });

  test("food counted after a dinner is not taken a second time when its record is taken back and comes again", async () => {
    const m = meal(await day(0), "dinner");
    await save(m);
    const one = phone();
    await one.load();
    const said = one.said(m, A, "changed", 70);
    assert.equal(await one.change([], said), "saved");
    const [record] = await rows("select created_at from intake_meals");
    await stock(4100);
    await one.load();
    assert.equal(await one.change([], one.said(m, A, null)), "saved");
    assert.equal(await stock(), 4100);
    const again = {
      ...said,
      entries: said.entries.map((e) => ({ ...e, at: record?.created_at })),
    };
    assert.equal(await one.change([], again), "saved");
    assert.deepEqual(await rows("select created_at from intake_meals"), [
      record,
    ]);
    assert.equal(await stock(), 4100);
  });

  for (const how of ["Undo", "nothing", "as planned", "ate out"] as const)
    test(`food counted after a dinner is not taken a second time when the first record changes and another stays: ${how}`, async () => {
      const m = meal(await day(0), "dinner");
      await save(m);
      await stock(5000);
      const one = phone();
      await one.load();
      assert.equal(
        await one.change([], one.said(m, C, "changed", 70)),
        "saved",
      );
      const taken = await stock();
      assert.ok(taken < 5000);
      await stock(4100);
      await one.load();
      assert.equal(
        await one.change([], one.said(m, B, "changed", 70)),
        "saved",
      );
      assert.equal(await stock(), 4100);
      await one.load();
      const steps =
        how === "ate out"
          ? [
              { ...one.said(m, C, null), change: undefined },
              aside(m, B),
              leaving(m),
            ]
          : [
              one.said(
                m,
                C,
                how === "Undo"
                  ? null
                  : how === "nothing"
                    ? "skipped"
                    : "as_planned",
              ),
            ];
      assert.equal(await one.change([m], ...steps), "saved");
      assert.equal(await stock(), 4100);
      // Nobody ate it any more, and it is eaten later after all: now it is taken.
      if (how !== "Undo") return;
      await one.load();
      assert.equal(await one.change([m], one.said(m, B, null)), "saved");
      await one.load();
      assert.equal(await one.change([], one.said(m, B, "skipped")), "saved");
      assert.equal(await stock(), 4100);
      await one.load();
      assert.equal(await one.change([], one.said(m, A, "changed", 9)), "saved");
      assert.equal(await stock(), 4100 - 760);
    });

  test("less is less of the plate as it is now, also on a screen that has not seen a new weight", async () => {
    const m = await dinner();
    const old = phone();
    await old.load();
    await weigh(m, 0, 380); // half of what was expected
    const less = (items: object[]) => {
      const step = old.said(m, A, "changed");
      return { ...step, entries: [{ ...step.entries[0], items }] };
    };
    assert.equal(
      await old.change([], less([{ position: 0, grams: 175, of: 250 }])),
      "saved",
    );
    assert.deepEqual(await ate(m), { A: 87.5 });
    // Without knowing what plate it was, the grams of an old screen mean nothing.
    assert.equal(
      await phone().change([], {
        ...less([{ position: 0, grams: 175 }]),
        entries: [
          {
            eater_id: B,
            status: "changed",
            items: [{ position: 0, grams: 175 }],
          },
        ],
      }),
      "changed_by_someone_else",
    );
  });

  test("a past meal nobody said anything about has used its food; the last one who did not eat it gives it back", async () => {
    const m = meal(await day(-1), "dinner");
    await rows(
      "insert into stock_items (household_id, product_id, location, amount, unit, counted_at) select id, $1, 'cupboard', 5000, 'g', now() - interval '3 days' from households",
      [FOOD[0]],
    );
    await save(m);
    assert.equal(await stock(), 5000 - 760);
    const one = phone();
    for (const [eater, left] of [
      [A, 5000 - 760],
      [B, 5000 - 760],
      [C, 5000],
    ] as const) {
      await one.load();
      assert.equal(
        await one.change([], one.said(m, eater, "skipped")),
        "saved",
      );
      assert.equal(await stock(), left);
    }
    await one.load();
    assert.equal(await one.change([], one.said(m, C, null)), "saved"); // Undo
    assert.equal(await stock(), 5000 - 760);
  });

  test("a request that the app does not send leaves no gap", async () => {
    const m = await dinner();
    const one = phone();
    await one.load();
    assert.equal(await one.change([], one.said(m, A, "skipped")), "saved");
    assert.equal(await one.change([], one.said(m, B, "changed", 70)), "saved");
    const before = await all();
    // "change" stands for "I have seen it" only when one person says what they ate, and only if it says something.
    for (const change of [null, randomUUID()])
      for (const step of [cancel(m), leaving(m), back(m), aside(m, A)])
        assert.equal(
          await phone().change([], { ...step, change }),
          "changed_by_someone_else",
        );
    assert.equal(
      await phone().change([], {
        ...one.said(m, B, "skipped"),
        change: null,
      }),
      "changed_by_someone_else",
    );
    for (const plate of [0, -5, null])
      await assert.rejects(
        one.change([], {
          ...one.said(m, B, "changed"),
          entries: [
            {
              eater_id: B,
              status: "changed",
              items: [{ position: 0, grams: 9, of: plate }],
            },
          ],
        }),
      );
    assert.equal(await all(), before);
    // Put aside twice, it still comes back as it was.
    const eaten = await ate(m);
    await one.load();
    assert.equal(
      await one.change([m], aside(m, A), aside(m, A), aside(m, B)),
      "saved",
    );
    assert.deepEqual(await ate(m), eaten);
    // Put aside and then said anew: the new word counts.
    await one.load();
    assert.equal(
      await one.change([m], aside(m, B), {
        ...one.said(m, B, "skipped"),
        change: undefined,
      }),
      "saved",
    );
    assert.deepEqual(await ate(m), { A: "skipped", B: "skipped" });
    // A record does not stay behind on the old day.
    await one.load();
    const still = await all();
    const moved = { ...json(m, seen(m)), date: await day(3) };
    assert.notEqual(
      await one.change([m], aside(m, A), aside(m, B), {
        do: "save",
        meals: [moved],
      }),
      "saved",
    );
    assert.equal(await all(), still);
  });

  test("somebody else's household cannot be changed", async () => {
    const m = await dinner();
    const one = phone();
    await one.load();
    const before = await all();
    const mark = (await rows("select last_change from planned_meals"))[0]
      ?.last_change;
    const stranger = randomUUID();
    await db.query("insert into auth.users values ($1)", [stranger]);
    await db.query(
      "with h as (insert into households (name) values ('Test') returning id) insert into household_members (household_id, user_id) select id, $1 from h",
      [stranger],
    );
    const answer = await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: stranger, role: "authenticated" }),
      ]);
      await tx.query("set local role authenticated");
      return (
        await tx.query<{ r: unknown }>(
          "select change_meal($1, '{}', $2, $3) as r",
          [
            randomUUID(),
            JSON.stringify([{ ...seen(m), change: mark }]),
            JSON.stringify([replace(m)]),
          ],
        )
      ).rows[0]?.r;
    });
    assert.equal(answer, "not_found");
    assert.equal(await all(), before);
    await db.query("delete from households where name = 'Test'");
  });
});
