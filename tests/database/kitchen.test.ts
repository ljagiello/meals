// Food at home that nobody counted is a guess with a number, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";

const ME = randomUUID();
const adult = randomUUID();
const meal = randomUUID();
const other = randomUUID();
/** 500 g a pack. */
const rice = randomUUID();
/** Nobody knows its pack. */
const pork = randomUUID();
const THIS = "20261224000100_always_an_amount.sql";
const SQL = new URL("../../supabase/migrations/", import.meta.url);

type Row = Record<string, unknown>;
/** Every migration, or those before this one. */
async function household(all = true) {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(SQL).sort())
    if (
      file.endsWith(".sql") &&
      !file.endsWith("_auth_gate.sql") &&
      (all || file < THIS)
    )
      await db.exec(readFileSync(new URL(file, SQL), "utf8"));
  await db.query("insert into auth.users values ($1)", [ME]);
  await db.exec("set time zone 'UTC'; update households set timezone = 'UTC'");
  await db.query(
    "insert into household_members (household_id, user_id) select id, $1 from households",
    [ME],
  );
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
  await as("insert into eaters (id, name) values ($1, 'Adult 1')", adult);
  for (const [id, name, pack_g] of [
    [rice, "Rice", 500],
    [pork, "Pork", null],
  ])
    await as("select save_product($1)", {
      id,
      name,
      aisle: "other",
      location: "fridge",
      pack_g,
      nutrition_source: "missing",
    });
  const [day] = await as("select private.today()::text as day");
  for (const [id, slot] of [
    [meal, "dinner"],
    [other, "lunch"],
  ])
    await db.query(
      "insert into planned_meals (id, household_id, date, slot, title) select $1, id, $2, $3, 'Sample' from households",
      [id, day?.day, slot],
    );
  return { db, as };
}
let { db, as } = {} as Awaited<ReturnType<typeof household>>;
before(async () => {
  ({ db, as } = await household());
});
beforeEach(async () => {
  await db.exec(
    "delete from shopping_lists; delete from stock_uses; delete from stock_items; update products set is_staple = false",
  );
});

const seen = (product: string, more: Row = {}) =>
  as("select set_stock($1)", [
    { product_id: product, location: "fridge", ...more },
  ]);
/** The row, and what the plan may rely on. */
const row = async (product: string, location = "fridge", from = as) =>
  (
    await from(
      `select s.amount::float8 as amount, s.unit, s.level, s.is_rough as rough, s.at_least_g::float8 as sure, a.low_g::float8 as low, a.high_g::float8 as high, a.is_stale as stale
       from stock_items s join stock_amounts a using (id) where s.product_id = $1 and s.location = $2`,
      product,
      location,
    )
  )[0];
const eat = (product: string, grams: number, id = meal, from = as) =>
  from(
    "select private.use_stock($1, null, $2, $3, now() + interval '1 hour')",
    id,
    product,
    grams,
  );
const undo = (id = meal, from = as) =>
  from("select private.put_back($1, null)", id);
const PACK = {
  amount: 500,
  unit: "g",
  level: null,
  rough: true,
  sure: 250,
  low: 250,
  high: null,
  stale: false,
};
const OPEN = {
  amount: null,
  unit: null,
  level: null,
  rough: true,
  sure: null,
  low: 250,
  high: null,
  stale: false,
};

describe("it is there, and nobody says how much", () => {
  test("one usual pack, a guess; half of it is what the plan relies on", async () => {
    await seen(rice);
    assert.deepEqual(await row(rice), PACK);
    // Also if whoever says it calls it exact.
    await db.exec("delete from stock_items");
    await seen(rice, { is_rough: false });
    assert.deepEqual(await row(rice), PACK);
  });
  test("this pack has a size of its own", async () => {
    await seen(pork, { pack_g: 300 });
    assert.deepEqual(await row(pork), {
      ...PACK,
      amount: 300,
      sure: 150,
      low: 150,
    });
  });
  test("no pack size: no amount is made up", async () => {
    await seen(pork);
    assert.deepEqual(await row(pork), OPEN);
  });
  test("a known amount, a known level and a guess that still holds stay", async () => {
    await seen(rice, { amount: 120, unit: "g", is_rough: false });
    await seen(rice);
    assert.equal((await row(rice))?.amount, 120);
    await seen(rice, { level: "half" });
    await seen(rice);
    assert.equal((await row(rice))?.level, "half");
    await db.exec("delete from stock_items");
    await seen(rice);
    await eat(rice, 100);
    await seen(rice);
    assert.equal((await row(rice))?.amount, 400);
  });
  test("used up, by a person or by the meals, and there again: one pack", async () => {
    await seen(rice, { amount: 0, unit: "g" });
    await seen(rice);
    assert.deepEqual(await row(rice), PACK);
    await eat(rice, 2000);
    await seen(rice);
    assert.deepEqual(await row(rice), PACK);
  });
  test("the photo review saves it the same way", async () => {
    const id = randomUUID();
    await as(
      "insert into imports (id, kind, status, photo_ids, draft) values ($1, 'stock', 'ready', array[gen_random_uuid()], '{}')",
      id,
    );
    await as("select save_import($1, $2)", id, {
      products: [],
      nutrition: [],
      aliases: [],
      recipes: [],
      stock: [{ product_id: rice, location: "fridge", amount: null }],
    });
    assert.deepEqual(await row(rice), PACK);
  });
});

describe("a meal takes some of a guess", () => {
  test("the amount and what is sure go down, and an Undo brings back both", async () => {
    await seen(rice);
    await eat(rice, 100);
    assert.deepEqual(await row(rice), {
      ...PACK,
      amount: 400,
      sure: 150,
      low: 150,
    });
    await undo();
    assert.deepEqual(await row(rice), PACK);
  });
  test("more than there can be: a little stays, never less than nothing, and it asks", async () => {
    await seen(rice);
    await eat(rice, 300);
    await eat(rice, 2000, other);
    const left = { ...PACK, amount: 50, sure: 0, low: 0, stale: true };
    assert.deepEqual(await row(rice), left);
    // Not in the order in which they were cooked.
    await undo();
    assert.equal((await row(rice))?.amount, 350);
    await undo(other);
    assert.deepEqual(await row(rice), PACK);
  });
  test("what is missing comes from the freezer", async () => {
    await seen(rice);
    await seen(rice, { location: "freezer", amount: 1000, unit: "g" });
    await eat(rice, 650);
    assert.equal((await row(rice))?.amount, 50);
    assert.equal((await row(rice, "freezer"))?.amount, 800);
  });
  test("no amount: only what is sure goes down, not below zero, and comes back", async () => {
    await seen(pork);
    await eat(pork, 100);
    assert.deepEqual(await row(pork), { ...OPEN, sure: 150, low: 150 });
    await eat(pork, 900, other);
    assert.deepEqual(await row(pork), {
      ...OPEN,
      sure: 0,
      low: 0,
      stale: true,
    });
    await undo(other);
    await undo();
    assert.deepEqual(await row(pork), { ...OPEN, sure: 250 });
  });
  test("a counted amount goes down to nothing, as before", async () => {
    await seen(rice, { amount: 300, unit: "g", is_rough: false });
    await eat(rice, 900);
    assert.deepEqual(
      [(await row(rice))?.amount, (await row(rice))?.sure],
      [0, null],
    );
    await undo();
    assert.equal((await row(rice))?.amount, 300);
  });
});

describe("shopping", () => {
  const item = async (product: string, need = 0) => {
    await as("select create_shopping_list()");
    const id = randomUUID();
    await db.query(
      "insert into shopping_items (id, household_id, list_id, source, product_id, label, need_g) select $1, household_id, id, 'manual', $2, 'Sample', $3 from shopping_lists where closed_at is null",
      [id, product, need],
    );
    return id;
  };
  const tick = (id: string, on: boolean, grams: number) =>
    as("select check_item($1, $2, $3)", id, on, grams);

  test("bought on top of what nobody counted: now there is a number, and the untick takes it away", async () => {
    await seen(pork);
    const id = await item(pork, 800);
    await tick(id, true, 800);
    const bought = await row(pork);
    assert.deepEqual([bought?.amount, bought?.low], [800, 800]);
    await tick(id, false, 0);
    assert.deepEqual(await row(pork), OPEN);
  });
  test("bought, and nobody said how much: one pack more", async () => {
    await seen(rice, { amount: 200, unit: "g", is_rough: false });
    const id = await item(rice);
    await tick(id, true, 0);
    const now = await row(rice);
    assert.deepEqual(
      [now?.amount, now?.low, now?.rough, now?.high],
      [700, 450, true, null],
    );
    await tick(id, false, 0);
    assert.deepEqual(
      [(await row(rice))?.amount, (await row(rice))?.sure],
      [200, null],
    );
  });
  test("the same without a pack size: what was there is still sure", async () => {
    await seen(pork, { amount: 300, unit: "g", is_rough: false });
    await tick(await item(pork), true, 0);
    assert.deepEqual(await row(pork), { ...OPEN, sure: 300, low: 300 });
  });
  test("I already have this: one usual pack, and the plan relies on it", async () => {
    for (const [product, amount] of [
      [rice, 500],
      [pork, null],
    ] as const) {
      await db.exec("delete from stock_items; delete from shopping_lists");
      await as("update products set is_staple = true where id = $1", product);
      await as("select create_shopping_list()");
      const [line] = await as(
        "select id from shopping_items where product_id = $1",
        product,
      );
      await as("select answer_check($1, true)", line?.id);
      assert.equal((await row(product))?.amount, amount);
      const [now] = await as(
        "select state from private.home_check('{}') where product_id = $1",
        product,
      );
      assert.equal(now?.state, "have");
    }
  });
});

test("rows from before get an amount: what meals took since is known", async () => {
  const old = await household(false);
  const put = (product: string, sure: number | null, location = "fridge") =>
    old.db.query(
      "insert into stock_items (household_id, product_id, location, at_least_g, counted_at) select id, $1, $2, $3, now() - interval '1 day' from households",
      [product, location, sure],
    );
  await put(rice, null);
  await eat(rice, 100, meal, old.as);
  await put(rice, -400, "cupboard");
  await put(rice, 1200, "freezer");
  await put(pork, null);
  await eat(pork, 511, meal, old.as);
  /** What the plan may rely on. The conversion must not make anything look more certain. */
  const certain = () =>
    old.as(
      `select product_id, location, low_g::float8 as low, high_g::float8 as high, is_low, is_stale from stock_amounts order by product_id, location`,
    );
  const before = await certain();
  assert.equal(before.length, 4);
  await old.db.exec(readFileSync(new URL(THIS, SQL), "utf8"));
  assert.deepEqual(await certain(), before);
  const now = (product: string, location?: string) =>
    row(product, location, old.as);
  assert.deepEqual(await now(rice), {
    ...PACK,
    amount: 400,
    sure: 150,
    low: 150,
  });
  assert.deepEqual(await now(rice, "cupboard"), {
    ...PACK,
    amount: 50,
    sure: 0,
    low: 0,
    stale: true,
  });
  // Somebody had said that this is there.
  assert.deepEqual(await now(rice, "freezer"), {
    ...PACK,
    amount: 1500,
    sure: 1200,
    low: 1200,
  });
  assert.deepEqual(await now(pork), { ...OPEN, sure: 0, low: 0, stale: true });
  await undo(meal, old.as);
  assert.deepEqual(await now(rice), PACK);
  assert.deepEqual(await now(pork), { ...OPEN, sure: 250 });
});
