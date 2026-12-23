// Throwing an import away, and the clean-up of its photos, on every migration in a throwaway Postgres 17. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { PGlite } from "pglite17";
import { ProductInput } from "../../src/domain/drafts.ts";

const ME = randomUUID();
let db: PGlite;
/** One statement as a signed-in adult, like the app does it. */
const mine = async (sql: string, params: unknown[] = []) => {
  let rows: Record<string, unknown>[] = [];
  await db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: ME, role: "authenticated" }),
    ]);
    await tx.query("set local role authenticated");
    rows = (await tx.query<Record<string, unknown>>(sql, params)).rows;
  });
  return rows;
};
/** What discardImport() in src/features/imports/save-review.ts sends. */
const throwAway = (id: string) =>
  mine(
    "update imports set status = 'discarded', draft = null, source_text = null where id = $1 and status <> 'saved' returning status",
    [id],
  );
const add = async (columns: string, values: string) => {
  const [row] = await mine(
    `insert into imports (kind, status, draft, ${columns}) values ('recipe', 'ready', '{}', ${values}) returning id`,
  );
  return String(row?.id);
};

before(async () => {
  db = new PGlite();
  const sql = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(sql).sort())
    if (file.endsWith(".sql") && !file.endsWith("_auth_gate.sql"))
      await db.exec(readFileSync(new URL(file, sql), "utf8"));
  await db.query("insert into auth.users values ($1)", [ME]);
  await db.query(
    "insert into household_members (household_id, user_id) select id, $1 from households",
    [ME],
  );
});
beforeEach(() => db.exec("delete from imports; delete from storage.objects"));

test("every kind of import can be thrown away, and its words are gone", async () => {
  for (const [columns, values] of [
    ["source_type, source_text", "'text', 'Soup'"],
    ["source_type, source_text", "'ai', 'soup'"],
    ["source_type, source_url", "'link', 'https://recipe.test/x'"],
    ["photo_ids", "array[gen_random_uuid()]"],
  ] as const) {
    const id = await add(columns, values);
    assert.deepEqual(await throwAway(id), [{ status: "discarded" }], values);
    const [row] = await mine("select source_text, draft from imports");
    assert.deepEqual(row, { source_text: null, draft: null });
    await db.exec("delete from imports");
  }
});

test("only a discarded import may be without a source", async () => {
  const id = await add("source_type, source_text", "'text', 'Soup'");
  for (const status of ["uploaded", "running", "ready", "failed", "saved"])
    await assert.rejects(
      mine("update imports set status = $1, source_text = null where id = $2", [
        status,
        id,
      ]),
      /imports_has_source/,
      status,
    );
  await throwAway(id);
  // Nobody can start it again.
  await assert.rejects(
    mine("update imports set status = 'running' where id = $1", [id]),
    /imports_has_source/,
  );
});

test("the clean-up copes with thrown away imports that have no source", async () => {
  await throwAway(await add("source_type, source_text", "'text', 'Soup'"));
  const [gone, kept] = [randomUUID(), randomUUID()];
  await throwAway(await add("photo_ids", `array['${gone}'::uuid]`));
  await add("photo_ids", `array['${kept}'::uuid]`);
  await db.exec(
    `insert into storage.objects (bucket_id, name) values ('imports', '${gone}/full.jpg'), ('imports', '${kept}/full.jpg')`,
  );
  assert.deepEqual(await mine("select name from photos_to_delete()"), [
    { name: `${gone}/full.jpg` },
  ]);
  await db.exec(`delete from storage.objects where name = '${gone}/full.jpg'`);
  await mine("select mark_photos_deleted()");
  assert.deepEqual(
    await mine(
      "select cardinality(photo_ids) as photos, photos_deleted_at is not null as done from imports order by photos_deleted_at is null, 1",
    ),
    [
      { photos: 1, done: true },
      { photos: 0, done: false },
      { photos: 1, done: false },
    ],
  );
  assert.deepEqual(await mine("select name from photos_to_delete()"), []);
});

test("the limits of a food in the app are those of its table", async () => {
  const { packG, portionG, pieceG, boosterG } = ProductInput.shape;
  const add = (column: string, value: number) =>
    mine(
      `insert into products (name, ${column}) values ('Test', $1) returning ${column}::float8 as saved`,
      [value],
    );
  for (const [column, schema] of [
    ["pack_g", packG],
    ["portion_g", portionG],
    ["piece_g", pieceG],
    ["booster_g", boosterG],
  ] as const) {
    const { minValue, maxValue } = schema.unwrap();
    for (const limit of [minValue, maxValue]) {
      assert(limit !== null);
      assert.deepEqual(await add(column, limit), [{ saved: limit }], column);
    }
    await assert.rejects(add(column, (maxValue ?? 0) + 0.1), /overflow/);
    await assert.rejects(add(column, 0.04), /check/);
  }
});
