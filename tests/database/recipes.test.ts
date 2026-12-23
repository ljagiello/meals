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

test("a weight that is taken back: the pot, the plates and the recipe are as before, and the meal does not count as weighed", async () => {
  const meal = randomUUID();
  await as(ME, "select save_plan($1)", [
    JSON.stringify([
      {
        id: meal,
        date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
        slot: "dinner",
        recipe_id: dish,
        title: "Creamy rice",
        eaters: [{ eater_id: adult }],
        components: [
          {
            recipe_component_id: part,
            position: 0,
            name: "Rice",
            role: "carb",
            batch_factor: 0.5,
            cooked_g: 400,
            kcal: 120,
            protein_g: 3,
            carbs_g: 25,
            fat_g: 1,
          },
        ],
        portions: [{ position: 0, eater_id: adult, grams: 400 }],
      },
    ]),
  ]);
  const pot = () =>
    one(
      `select p.id, p.cooked_g::float8 as cooked, p.cooked_g_measured as weighed, p.kcal::float8 as kcal, o.grams::float8 as plate
       from planned_components p join portions o on o.planned_component_id = p.id where p.planned_meal_id = $1`,
      meal,
    );
  const start = await pot();
  await one("select weigh_component($1, 600)", start.id);
  assert.deepEqual(await pot(), {
    ...start,
    cooked: 600,
    weighed: true,
    kcal: 80,
    plate: 600,
  });
  assert.deepEqual(await weights(), [1200, null]);
  // Twice, because the answer to the first try can be lost.
  for (const _ of [1, 2])
    await one("select undo_weight($1, $2)", start.id, {
      cooked_g: 400,
      is_weighed: false,
      remembered_g: null,
    });
  assert.deepEqual(await pot(), start);
  assert.deepEqual(await weights(), [null, null]);

  // It was weighed before: that weight comes back.
  await one("select weigh_component($1, 500)", start.id);
  await one("select weigh_component($1, 800)", start.id);
  await one("select undo_weight($1, $2)", start.id, {
    cooked_g: 500,
    is_weighed: true,
    remembered_g: 1000,
  });
  const again = await pot();
  assert.deepEqual([again.cooked, again.weighed], [500, true]);
  assert.deepEqual(await weights(), [1000, null]);
  await assert.rejects(
    one("select undo_weight($1, $2)", randomUUID(), { cooked_g: 1 }),
    (error: { code?: string }) => error.code === "P0002",
  );
});
