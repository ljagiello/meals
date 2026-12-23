// The functions behind setup and the Household page, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";
import { SLOTS } from "../../src/domain/drafts.ts";
import { guessMeal, type SetupEater } from "../../src/domain/plan.ts";
import { guessJson, setupJson } from "../../src/domain/rpc.ts";

const ME = randomUUID();
const OTHER = randomUUID();
const STRANGER = randomUUID();
const adult = randomUUID();
const second = randomUUID();
const teen = randomUUID();
const TARGET = {
  kcalMin: 1850,
  kcalTarget: 2000,
  kcalMax: 2150,
  proteinG: 100,
  carbsG: null,
  fatG: null,
  fiberG: null,
  reviewOn: null,
};
const LUNCH = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, slot: "lunch" }));

let db: PGlite;
/** One call as a signed-in account, like the app does it. */
const as = async (who: string, sql: string, params: unknown[] = []) => {
  let rows: Record<string, unknown>[] = [];
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: who, role: "authenticated" }),
    ]);
    await tx.query("set local role authenticated");
    rows = (await tx.query<Record<string, unknown>>(sql, params)).rows;
  });
  return rows;
};
const call = async (who: string, sql: string, params: unknown[] = []) =>
  (await as(who, `select ${sql} as r`, params))[0]?.r;
const all = async (sql: string) =>
  (await db.query<Record<string, unknown>>(sql)).rows;
/** What counts today for a person's lunch on Monday. */
const mondayLunch = async (eater: string, daysAhead = 0) =>
  (
    await db.query<{
      is_away: boolean;
      size: string | null;
      estimate: { kcal: number } | null;
    }>(
      `select is_away, size, estimate from usual_meals where eater_id = '${eater}' and weekday = 1 and slot = 'lunch'
       and effective_from <= current_date + ${daysAhead} order by effective_from desc limit 1`,
    )
  ).rows[0];

before(async () => {
  db = new PGlite();
  const sql = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(sql).sort())
    if (file.endsWith(".sql") && !file.endsWith("_auth_gate.sql"))
      await db.exec(readFileSync(new URL(file, sql), "utf8"));
  for (const id of [ME, OTHER, STRANGER])
    await db.query("insert into auth.users values ($1)", [id]);
  // UTC, so that current_date in these tests is the household's date.
  await db.exec("set time zone 'UTC'; update households set timezone = 'UTC'");
  await db.query(
    "insert into household_members (household_id, user_id) select h.id, u from households h cross join unnest($1::uuid[]) u",
    [[ME, OTHER]],
  );
});

beforeEach(async () => {
  await db.exec("delete from eaters");
  const people: SetupEater[] = [
    { id: adult, name: "Adult 1", isMe: true, targetMode: "range" },
    { id: second, name: "Adult 2", isMe: false, targetMode: "range" },
    { id: teen, name: "Teen", isMe: false, targetMode: "floor" },
  ].map((person) => ({
    ...person,
    targetMode: person.targetMode === "floor" ? "floor" : "range",
    target: person.id === teen ? null : TARGET,
    usuallyAway: [],
  }));
  assert.equal(
    await call(ME, "setup_eaters($1)", [JSON.stringify(setupJson(people))]),
    "created",
  );
});

describe("how big a usual meal elsewhere is", () => {
  const set = (eater: string, size: string) =>
    call(ME, "set_usual_meals($1, $2)", [
      eater,
      JSON.stringify(LUNCH.map((meal) => ({ ...meal, size }))),
    ]);

  test("small and big have the numbers of guessMeal() for every meal of the day", async () => {
    for (const kcalTarget of [1500, 1850, 2000, 2430, 3100])
      for (const slot of SLOTS)
        for (const size of ["small", "big"] as const) {
          await db.query(
            "update eater_targets set kcal_min = 800, kcal_max = null, kcal_target = $1 where eater_id = $2",
            [kcalTarget, adult],
          );
          await call(ME, "set_usual_meals($1, $2)", [
            adult,
            JSON.stringify([{ weekday: 1, slot, size }]),
          ]);
          const [row] = await all(
            `select estimate from usual_meals where eater_id = '${adult}' and is_away`,
          );
          const name = size === "small" ? "Small meal" : "Big meal";
          assert.deepEqual(
            row?.estimate,
            guessJson(guessMeal(size, { ...TARGET, kcalTarget }, slot, name)),
            `${kcalTarget} ${slot} ${size}`,
          );
        }
  });

  test("a normal meal keeps no numbers, so it follows the target by itself", async () => {
    await set(adult, "normal");
    assert.deepEqual(await mondayLunch(adult), {
      is_away: true,
      size: "normal",
      estimate: null,
    });
  });

  test("without a target the size is kept, and the numbers come with the target", async () => {
    await set(teen, "big");
    assert.deepEqual(await mondayLunch(teen), {
      is_away: true,
      size: "big",
      estimate: null,
    });
    await as(
      ME,
      "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, protein_g) values ($1, current_date, 2000, 2400, 60)",
      [teen],
    );
    const lunch = await mondayLunch(teen);
    assert.equal(lunch?.size, "big");
    assert.equal(lunch?.estimate?.kcal, 1260); // 2400 x 35% x 1.5
  });

  test("a new target counts from its day on; earlier days keep their guess", async () => {
    await set(adult, "small");
    const before = await mondayLunch(adult);
    await db.exec(
      "update usual_meals set effective_from = effective_from - 20; update eater_targets set effective_from = effective_from - 20",
    );
    await as(
      ME,
      "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, protein_g) values ($1, current_date, 2000, 3000, 100)",
      [adult],
    );
    assert.deepEqual(await mondayLunch(adult, -1), before);
    assert.equal(
      (await mondayLunch(adult))?.estimate?.kcal,
      740, // 3000 x 35% x 0.7 = 735
    );
  });

  test("somebody who eats with us again is not brought back by a new target", async () => {
    await set(adult, "small");
    await db.exec("update usual_meals set effective_from = effective_from - 5");
    await call(ME, "set_usual_meals($1, '[]')", [adult]);
    await db.exec(
      `update eater_targets set kcal_target = 2100 where eater_id = '${adult}'`,
    );
    assert.equal((await mondayLunch(adult))?.is_away, false);
  });

  test("an unknown size is refused and changes nothing", async () => {
    await set(adult, "small");
    await assert.rejects(set(adult, "huge"));
    assert.equal((await mondayLunch(adult))?.size, "small");
  });
});

describe("which one are you", () => {
  const linked = async () =>
    Object.fromEntries(
      (await all("select name, user_id from eaters")).map((row) => [
        row.name,
        row.user_id,
      ]),
    );

  test("the second account takes a free name once", async () => {
    assert.equal(await call(OTHER, "link_me($1)", [second]), "saved");
    assert.equal(await call(OTHER, "link_me($1)", [second]), "already");
    assert.deepEqual(await linked(), {
      "Adult 1": ME,
      "Adult 2": OTHER,
      Teen: null,
    });
  });

  test("nobody can take the other account's name", async () => {
    assert.equal(await call(OTHER, "link_me($1)", [adult]), "taken");
    assert.equal((await linked())["Adult 1"], ME);
  });

  test("a wrong answer can be corrected", async () => {
    await call(OTHER, "link_me($1)", [teen]);
    assert.equal(await call(OTHER, "link_me($1)", [second]), "saved");
    assert.deepEqual(await linked(), {
      "Adult 1": ME,
      "Adult 2": OTHER,
      Teen: null,
    });
  });

  test("a stranger finds nobody", async () => {
    assert.equal(await call(STRANGER, "link_me($1)", [second]), "not_found");
    assert.equal((await linked())["Adult 2"], null);
  });
});

test("shops take the given order; one that the phone did not know comes last", async () => {
  const names = async () =>
    (await all("select name from stores order by position, name")).map(
      (row) => row.name,
    );
  const ids = Object.fromEntries(
    (await all("select id, name from stores")).map((row) => [row.name, row.id]),
  );
  await as(ME, "insert into stores (name, position) values ('Market', 1)");
  await call(ME, "order_stores($1)", [
    [ids.Costco, ids.Safeway, ids["Whole Foods"], ids["Trader Joe's"]],
  ]);
  assert.deepEqual(await names(), [
    "Costco",
    "Safeway",
    "Whole Foods",
    "Trader Joe's",
    "Market",
  ]);
  await call(STRANGER, "order_stores($1)", [[ids.Safeway]]);
  assert.equal((await names())[0], "Costco", "a stranger changes nothing");
});
