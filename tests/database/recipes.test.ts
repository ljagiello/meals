// Two people change one recipe, and a weight that is taken back, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";

const ME = randomUUID();
const OTHER = randomUUID();
const adult = randomUUID();
const rice = randomUUID();
const cream = randomUUID();
const dish = randomUUID();
const part = randomUUID();
const sauce = randomUUID();

type Row = Record<string, unknown>;
let db: PGlite;
/** One call as a signed-in account, like the app does it. */
const as = async (who: string, sql: string, params: unknown[] = []) => {
  let rows: Row[] = [];
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: who, role: "authenticated" }),
    ]);
    await tx.query("set local role authenticated");
    rows = (await tx.query<Row>(sql, params)).rows;
  });
  return rows;
};
const one = async (sql: string, ...params: unknown[]) =>
  (await as(ME, sql, params))[0] ?? {};

const line = (food: string, grams: number) => ({
  product_id: food,
  grams,
  quantity: grams,
  unit: "g",
});
const recipe = (more: Row = {}, riceG = 300) => ({
  id: dish,
  title: "Creamy rice",
  servings: 3,
  slots: ["dinner"],
  steps: [{ title: null, text: "Cook the rice.", minutes: null }],
  components: [
    {
      id: part,
      name: "Rice",
      role: "carb",
      cooked_weight_g: null,
      ingredients: [line(rice, riceG)],
    },
    {
      id: sauce,
      name: "Cream",
      role: "sauce",
      cooked_weight_g: null,
      ingredients: [line(cream, 200)],
    },
  ],
  ...more,
});
const save = (who: string, p: Row) =>
  as(who, "select save_recipe($1)", [JSON.stringify(p)]);
const version = async () =>
  (await one("select version from recipes where id = $1", dish)).version;
const title = async () =>
  (await one("select title from recipes where id = $1", dish)).title;
const weights = async () =>
  (
    await as(
      ME,
      "select cooked_weight_g::float8 as g from recipe_components where recipe_id = $1 order by position",
      [dish],
    )
  ).map(({ g }) => g);
const changedSince = (error: { code?: string }) => error.code === "P0010";

before(async () => {
  db = new PGlite();
  const sql = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(sql).sort())
    if (file.endsWith(".sql") && !file.endsWith("_auth_gate.sql"))
      await db.exec(readFileSync(new URL(file, sql), "utf8"));
  for (const id of [ME, OTHER])
    await db.query("insert into auth.users values ($1)", [id]);
  await db.exec("set time zone 'UTC'; update households set timezone = 'UTC'");
  await db.query(
    "insert into household_members (household_id, user_id) select h.id, u from households h cross join unnest($1::uuid[]) u",
    [[ME, OTHER]],
  );
  await as(ME, "insert into eaters (id, name) values ($1, 'Adult 1')", [adult]);
  for (const [id, name] of [
    [rice, "Rice"],
    [cream, "Cream"],
  ])
    await as(ME, "select save_product($1)", [
      JSON.stringify({ id, name, nutrition_source: "missing" }),
    ]);
});

beforeEach(async () => {
  await db.exec("delete from planned_meals; delete from recipes");
  await save(ME, recipe());
});

describe("two people change one recipe", () => {
  test("whoever opened an older version is refused, and nothing of it is written", async () => {
    const seen = await version();
    const step = { title: null, text: "Serve hot.", minutes: null };
    await save(OTHER, {
      ...recipe({ steps: [...recipe().steps, step] }),
      seen_version: seen,
      version: randomUUID(),
    });
    const late = {
      ...recipe({ title: "My creamy rice" }, 500),
      seen_version: seen,
      version: randomUUID(),
    };
    await assert.rejects(save(ME, late), changedSince);
    const now = await one(
      `select title, jsonb_array_length(steps) as steps, (select sum(i.grams)::float8 from recipe_ingredients i
         join recipe_components c on c.id = i.component_id where c.recipe_id = r.id) as grams
       from recipes r where id = $1`,
      dish,
    );
    assert.deepEqual(now, { title: "Creamy rice", steps: 2, grams: 500 });
    await save(ME, { ...late, seen_version: await version() });
    assert.equal(await title(), "My creamy rice");
  });

  test("the new foods of a recipe are saved with it, or not at all", async () => {
    const saffron = randomUUID();
    const mine = {
      ...recipe(),
      components: [
        { ...recipe().components[0], ingredients: [line(saffron, 1)] },
      ],
      new_foods: [
        { id: saffron, name: "Saffron", nutrition_source: "missing" },
      ],
      seen_version: randomUUID(),
      version: randomUUID(),
    };
    const foods = async () =>
      (await as(ME, "select name from products where id = $1", [saffron])).map(
        ({ name }) => name,
      );
    await assert.rejects(save(ME, mine), changedSince);
    assert.deepEqual(await foods(), []);
    const again = { ...mine, seen_version: await version() };
    await save(ME, again);
    await save(ME, again);
    assert.deepEqual(await foods(), ["Saffron"]);
  });

  test("the same save twice is one change, also when more was typed before the second", async () => {
    const mine = {
      ...recipe({ title: "First" }),
      seen_version: await version(),
      version: randomUUID(),
    };
    await save(ME, mine);
    await save(ME, mine);
    await save(ME, { ...mine, title: "Second" });
    assert.equal(await title(), "Second");
    assert.equal(await version(), mine.version);
    // Somebody else changed it between the two tries.
    await save(OTHER, {
      ...recipe({ title: "Third" }),
      seen_version: mine.version,
      version: randomUUID(),
    });
    await assert.rejects(save(ME, mine), changedSince);
    assert.equal(await title(), "Third");
  });

  test("a new recipe: the second try after a lost answer is no change by somebody else", async () => {
    await db.exec("delete from recipes");
    const mine = {
      ...recipe(),
      seen_version: null,
      version: randomUUID(),
    };
    await save(ME, mine);
    await save(ME, { ...mine, title: "Second" });
    assert.equal(await title(), "Second");
    await assert.rejects(
      save(OTHER, { ...mine, version: randomUUID() }),
      changedSince,
    );
  });

  test("an import or a starter recipe says nothing about versions: it is written, and an open editor notices", async () => {
    const seen = await version();
    await save(OTHER, recipe({ title: "Imported" }));
    assert.equal(await title(), "Imported");
    assert.notEqual(await version(), seen);
    await assert.rejects(
      save(ME, { ...recipe(), seen_version: seen, version: randomUUID() }),
      changedSince,
    );
  });

  test("what is no change of the recipe refuses nothing: removed, put back, resting, weighed", async () => {
    const seen = await version();
    await as(OTHER, "update recipes set archived_at = now() where id = $1", [
      dish,
    ]);
    await as(OTHER, "update recipes set archived_at = null where id = $1", [
      dish,
    ]);
    await as(
      OTHER,
      "insert into reactions (eater_id, recipe_id, reaction, from_date, until_date) values ($1, $2, 'dislike', current_date, current_date + 30)",
      [adult, dish],
    );
    await as(
      OTHER,
      "update recipe_components set cooked_weight_g = 900 where id = $1",
      [part],
    );
    assert.equal(await version(), seen);
    await save(ME, {
      ...recipe({ title: "Mine" }),
      seen_version: seen,
      version: randomUUID(),
    });
    assert.equal(await title(), "Mine");
  });

  test("a pot weighed while the recipe is open keeps its weight, unless its food was changed", async () => {
    const seen = await version();
    await as(
      OTHER,
      "update recipe_components set cooked_weight_g = 700 where recipe_id = $1",
      [dish],
    );
    await save(ME, {
      ...recipe({ title: "Mine" }, 450),
      seen_version: seen,
      version: randomUUID(),
    });
    assert.deepEqual(await weights(), [null, 700]);
  });
});

test("a line whose amount nobody knows yet says so until it gets one", async () => {
  const open = async () =>
    (
      await as(
        ME,
        `select i.amount_open as o from recipe_ingredients i join recipe_components c on c.id = i.component_id
         where c.recipe_id = $1 order by c.position`,
        [dish],
      )
    ).map(({ o }) => o);
  assert.deepEqual(await open(), [false, false]);
  const asking = recipe();
  const nobodyKnows = {
    product_id: rice,
    grams: null,
    quantity: null,
    unit: "to_taste",
    grams_source: "estimate",
  };
  const [first, second] = asking.components;
  const save1 = (line: Row) =>
    save(ME, {
      ...asking,
      components: [{ ...first, ingredients: [line] }, second],
    });
  await save1({ ...nobodyKnows, amount_open: true });
  assert.deepEqual(await open(), [true, false]);
  await save1({ ...nobodyKnows, amount_open: false });
  assert.deepEqual(await open(), [false, false]);
  // An amount is an answer.
  await assert.rejects(
    save1({ ...line(rice, 300), amount_open: true }),
    (error: { code?: string }) => error.code === "23514",
  );
});

describe("the pot is weighed", () => {
  const second = randomUUID();
  const teen = randomUUID();
  /** A planned pot of 2000 g with plates of 666, 734 and 600 g. The recipe is written for twice as much. */
  const planned = async (daysAhead = 1, batch_factor = 0.5) => {
    const id = randomUUID();
    const eaters = [adult, second, teen];
    await as(ME, "select save_plan($1)", [
      JSON.stringify([
        {
          id,
          date: new Date(Date.now() + daysAhead * 86_400_000)
            .toISOString()
            .slice(0, 10),
          slot: "dinner",
          recipe_id: dish,
          title: "Creamy rice",
          eaters: eaters.map((eater_id) => ({ eater_id })),
          components: [
            {
              recipe_component_id: part,
              position: 0,
              name: "Rice",
              role: "carb",
              batch_factor,
              cooked_g: 2000,
              kcal: 77.77,
              protein_g: 3.33,
              carbs_g: 9,
              fat_g: 1,
            },
          ],
          portions: [666, 734, 600].map((grams, i) => ({
            position: 0,
            eater_id: eaters[i],
            grams,
          })),
        },
      ]),
    ]);
    const [row] = await as(
      ME,
      "select id from planned_components where planned_meal_id = $1",
      [id],
    );
    return String(row?.id);
  };
  const pot = async (id: string) => {
    const [row] = await as(
      ME,
      `select cooked_g::float8 as cooked, cooked_g_measured as weighed, kcal::float8 as kcal, protein_g::float8 as protein,
         (select array_agg(o.grams::float8 order by array_position($2::uuid[], o.eater_id)) from portions o where o.planned_component_id = c.id) as plates
       from planned_components c where id = $1`,
      [id, [adult, second, teen]],
    );
    const { cooked, weighed, kcal, protein, plates } = row as {
      cooked: number;
      weighed: boolean;
      kcal: number;
      protein: number;
      plates: number[];
    };
    // Closer than anybody can weigh.
    const near = (number: number) => Math.round(number * 1000) / 1000;
    return {
      cooked,
      weighed,
      kcal: near(kcal),
      protein: near(protein),
      plates: plates.map(near),
    };
  };
  const weigh = (who: string, id: string, grams: number, seen: number) =>
    as(who, "select weigh_component($1, $2, true, $3)", [id, grams, seen]);
  const undo = (who: string, id: string, was: Row) =>
    as(who, "select undo_weight($1, $2)", [id, was]);
  const estimated = { cooked_g: 2000, is_weighed: false, remembered_g: null };

  before(async () => {
    for (const [id, name] of [
      [second, "Adult 2"],
      [teen, "Teen"],
    ])
      await as(ME, "insert into eaters (id, name) values ($1, $2)", [id, name]);
  });

  test("taken back: the pot, the plates and the recipe are as before, and the meal does not count as weighed", async () => {
    const id = await planned();
    const start = await pot(id);
    await weigh(ME, id, 3000, 2000);
    assert.deepEqual(await pot(id), {
      cooked: 3000,
      weighed: true,
      kcal: 51.847,
      protein: 2.22,
      plates: [999, 1101, 900],
    });
    assert.deepEqual(await weights(), [6000, null]);
    // Twice, because the answer to the first try can be lost.
    for (const _ of [1, 2]) await undo(ME, id, { ...estimated, set_g: 3000 });
    assert.deepEqual(await pot(id), start);
    assert.deepEqual(await weights(), [null, null]);

    // It was weighed before: that weight comes back.
    await weigh(ME, id, 2500, 2000);
    await weigh(ME, id, 2600, 2500);
    await undo(ME, id, {
      cooked_g: 2500,
      is_weighed: true,
      remembered_g: 5000,
      set_g: 2600,
    });
    const again = await pot(id);
    assert.deepEqual([again.cooked, again.weighed], [2500, true]);
    assert.deepEqual(await weights(), [5000, null]);
    // Without set_g nothing is compared.
    await undo(ME, id, estimated);
    assert.deepEqual(await pot(id), start);
    assert.deepEqual(await weights(), [null, null]);
    await assert.rejects(
      undo(ME, randomUUID(), estimated),
      (error: { code?: string }) => error.code === "P0002",
    );
  });

  test("a slip changes nothing for good, whether it is taken back or typed again", async () => {
    const id = await planned();
    const start = await pot(id);
    await weigh(ME, id, 20, 2000);
    assert.deepEqual((await pot(id)).plates, [6.66, 7.34, 6]);
    await undo(ME, id, { ...estimated, set_g: 20 });
    assert.deepEqual(await pot(id), start);

    await weigh(ME, id, 20, 2000);
    await weigh(ME, id, 2000, 20);
    assert.deepEqual(await pot(id), { ...start, weighed: true });
    for (const grams of [30, 49_999, 21, 1777, 2000])
      await weigh(ME, id, grams, (await pot(id)).cooked);
    assert.deepEqual(await pot(id), { ...start, weighed: true });

    // So little food cannot have that much in it: nothing is written.
    await assert.rejects(
      weigh(ME, id, 1, 2000),
      (error: { code?: string }) => error.code === "22003",
    );
    assert.deepEqual(await pot(id), { ...start, weighed: true });
    assert.deepEqual(await weights(), [4000, null]);
  });

  test("a newer weight from the other phone stays, in the pot and in the recipe", async () => {
    const id = await planned();
    await weigh(ME, id, 1500, 2000);
    await weigh(OTHER, id, 1800, 1500);
    const newer = await pot(id);
    await assert.rejects(
      undo(ME, id, { ...estimated, set_g: 1500 }),
      changedSince,
    );
    // Nor does a phone that still shows the estimate weigh over it. Undo there would bring the estimate back.
    await assert.rejects(weigh(ME, id, 1700, 2000), changedSince);
    assert.deepEqual(await pot(id), newer);
    assert.deepEqual(await weights(), [3600, null]);
    // The answer to a weighing got lost: the same one again is fine.
    await weigh(OTHER, id, 1800, 1500);
    assert.deepEqual(await pot(id), newer);
  });

  test("the recipe forgets a weight that is taken back, but not what a later meal taught it", async () => {
    // Also where the amounts do not divide evenly.
    const id = await planned(1, 0.333);
    await weigh(ME, id, 1500, 2000);
    assert.deepEqual(await weights(), [4504.5, null]);
    await undo(ME, id, { ...estimated, set_g: 1500 });
    assert.deepEqual(await weights(), [null, null]);

    const later = await planned(2, 0.667);
    await weigh(ME, id, 1500, 2000);
    await weigh(OTHER, later, 1800, 2000);
    await undo(ME, id, { ...estimated, set_g: 1500 });
    assert.equal((await pot(id)).cooked, 2000);
    assert.deepEqual(await weights(), [2698.7, null]);
  });
});
