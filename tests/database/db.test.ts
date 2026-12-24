// Loads every migration into a throwaway in-process Postgres and tests it as real roles. Run: pnpm test:db
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, describe, test } from "node:test";
import { PGlite as PG19 } from "@electric-sql/pglite";
import { PGlite as PG17 } from "pglite17";
import {
  type LabelDraft,
  SaveImportInput,
  type Slot,
} from "../../src/domain/drafts.ts";
import {
  guessFromDescription,
  guessMeal,
  IntakeEntry,
  MealGuess,
  MealSeen,
  PlannedMealInput,
  SetupEater,
} from "../../src/domain/plan.ts";
import {
  cookAmount,
  type EaterPortion,
  type Macros,
  macrosOf,
  otherMeals,
  type PlanComponent,
  portionFor,
  reweigh,
  totalCarbs,
} from "../../src/domain/portioning.ts";
import {
  entriesJson,
  guessJson,
  importJson,
  mealJson as planJson,
  seenJson,
  setupJson,
  snake,
} from "../../src/domain/rpc.ts";
import { buyAmount, lineView } from "../../src/domain/shopping.ts";
import {
  BOOSTERS,
  componentTotals,
  DAY,
  PRODUCTS,
  type ProductKey,
  planComponents,
  product,
  RECIPES,
  type SeedRecipe,
} from "./sample.ts";

type Row = Record<string, unknown>;
interface Tx {
  query<T>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; affectedRows?: number | undefined }>;
}
interface Db extends Tx {
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T | undefined>;
}
type Who = keyof typeof DAY;
type RecipeKey = keyof typeof RECIPES;
const WHO: Who[] = ["adult1", "adult2", "teen"];
const U = {
  adult1: "00000000-0000-4000-8000-0000000000a1",
  adult2: "00000000-0000-4000-8000-0000000000a2",
  outsider: "00000000-0000-4000-8000-0000000000c3",
  neighbour: "00000000-0000-4000-8000-0000000000d4",
};
const H2 = "20000000-0000-4000-8000-000000000002";
const TABLES = [
  "eaters",
  "eater_targets",
  "usual_meals",
  "imports",
  "stores",
  "products",
  "product_measures",
  "product_stores",
  "product_aliases",
  "recipes",
  "recipe_components",
  "recipe_ingredients",
  "recipe_ratings",
  "reactions",
  "planned_meals",
  "planned_meal_eaters",
  "planned_components",
  "portions",
  "planned_boosters",
  "intake_meals",
  "intake_items",
  "stock_items",
  "stock_uses",
  "shopping_lists",
  "shopping_items",
  "shopping_visits",
];
const VIEWS = [
  "component_nutrition",
  "recipe_nutrition",
  "stock_amounts",
  "shopping_lines",
];
const HERE = new URL("./", import.meta.url),
  SQL = new URL("../../supabase/migrations/", import.meta.url);
/** Everything that runs in production, in this order, except the login hooks: those need the real auth server (e2e/signup-hook.spec.ts). */
const MIGRATIONS = readdirSync(SQL)
  .filter((f) => f.endsWith(".sql") && !f.endsWith("_auth_gate.sql"))
  .sort()
  .map((f) => new URL(f, SQL));
const SCHEMA =
    MIGRATIONS.find((f) => f.pathname.endsWith("_schema.sql")) ?? SQL,
  HOUSEHOLD =
    MIGRATIONS.find((f) => f.pathname.endsWith("_household.sql")) ?? SQL;
type Meal = { id: string; json: Row };
const code =
  (...c: string[]) =>
  (e: unknown): boolean => {
    assert.ok(c.includes(String((e as { code?: string }).code)), String(e));
    return true;
  };
const near = (a: number, b: number, tol: number, what: string): void =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

for (const [label, make] of [
  ["Postgres 17", (): Db => new PG17() as Db],
  ["Postgres 19", (): Db => new PG19() as Db],
] as const)
  describe(label, () => {
    let db: Db,
      today = "",
      H1 = "";
    const as = async <T>(
      who: keyof typeof U | "anon",
      fn: (tx: Tx) => Promise<T>,
    ): Promise<T> => {
      const out = await db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claims', $1, true)", [
          who === "anon"
            ? "{}"
            : JSON.stringify({ sub: U[who], role: "authenticated" }),
        ]);
        await tx.query(
          who === "anon"
            ? "set local role anon"
            : "set local role authenticated",
        );
        return { v: await fn(tx) };
      });
      assert.ok(out);
      return out.v;
    };
    const one = async <T extends Row>(
      tx: Tx,
      sql: string,
      p: unknown[] = [],
    ): Promise<T> => {
      const r = (await tx.query<T>(sql, p)).rows[0];
      assert.ok(r, sql);
      return r;
    };
    /** Call as a member, in its own transaction, like the app does. */
    const call = async (
      sql: string,
      p: unknown[] = [],
      who: "adult1" | "adult2" = "adult1",
    ): Promise<unknown> =>
      as(
        who,
        async (tx) => (await one<{ r: unknown }>(tx, `select ${sql} r`, p)).r,
      );
    const num = async (sql: string, p: unknown[] = []): Promise<number> =>
      Number((await one<{ n: unknown }>(db, `select (${sql}) n`, p)).n);
    const day = (o: number): string =>
      new Date(Date.parse(today) + o * 86400000).toISOString().slice(0, 10);
    const days = (from: string, to: string): string[] => {
      const out: string[] = [];
      for (
        let d = from;
        d <= to;
        d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)
      )
        out.push(d);
      return out;
    };
    const pid = new Map<ProductKey, string>(),
      eid = new Map<string, string>(),
      rid = new Map<string, string>(),
      sid = new Map<string, string>();
    const P = (k: ProductKey): string => pid.get(k) ?? "",
      E = (w: Who): string => eid.get(w) ?? "",
      R = (k: RecipeKey): string => rid.get(k) ?? "";

    const recipeJson = (
      r: SeedRecipe,
      more: Row = {},
      ids: string[] = [],
    ): Row => ({
      title: r.title,
      servings: r.servings,
      slots: r.slots,
      tags: ["test"],
      steps: [{ title: null, text: "Cook.", minutes: null }],
      ...more,
      components: r.components.map((c, i) => ({
        id: ids[i] ?? null,
        name: c.name,
        role: c.role,
        cooked_weight_g: c.cookedWeightG ?? null,
        ingredients: c.ingredients.map(([k, g, q, u]) => ({
          product_id: P(k),
          grams: g,
          quantity: q,
          unit: u,
        })),
      })),
    });

    /** What the app sends to save_plan() for one meal. */
    const mealJson = async (
      key: RecipeKey,
      date: string,
      slot: Slot,
      who: Who[],
      o: {
        id?: string;
        extra?: number;
        leftoverOf?: string;
        away?: Row[];
        boosters?: Row[];
      } = {},
    ): Promise<{
      id: string;
      json: Row;
      portions: EaterPortion[];
      cs: PlanComponent[];
    }> => {
      const cs = planComponents(RECIPES[key]),
        view = (
          await db.query<{
            recipe_component_id: string;
            cooked_g: string;
            missing_count: string;
            fiber: string;
            fiber_partial: boolean;
          }>(
            "select recipe_component_id, cooked_g, missing_count, fiber_g * 100 / cooked_g as fiber, fiber_partial from component_nutrition where recipe_id = $1 order by position",
            [R(key)],
          )
        ).rows;
      const portions = who.map((w) =>
          portionFor(
            cs,
            { id: w, mode: DAY[w].mode, day: DAY[w].day, otherMeals: [] },
            slot,
            BOOSTERS,
          ),
        ),
        id = o.id ?? randomUUID();
      return {
        id,
        portions,
        cs,
        json: {
          id,
          date,
          slot,
          recipe_id: R(key),
          title: RECIPES[key].title,
          extra_servings: o.extra ?? 0,
          leftover_of: o.leftoverOf ?? null,
          eaters: [...who.map((w) => ({ eater_id: E(w) })), ...(o.away ?? [])],
          components: cs.map((c, i) => {
            const v = view[i];
            assert.ok(v);
            const a = cookAmount(c, Number(v.cooked_g), portions, o.extra ?? 0);
            return {
              recipe_component_id: v.recipe_component_id,
              position: i,
              name: c.name,
              role: c.role,
              batch_factor: a.batchFactor,
              cooked_g: a.cookedG,
              kcal: c.per100g.kcal,
              protein_g: c.per100g.proteinG,
              carbs_g: c.per100g.carbsG,
              fat_g: c.per100g.fatG,
              fiber_g: Number(v.fiber),
              fiber_partial: v.fiber_partial,
              missing_count: Number(v.missing_count),
            };
          }),
          portions: portions.flatMap((x) =>
            cs.map((c, i) => ({
              position: i,
              eater_id: E(x.eaterId as Who),
              grams: x.grams[c.id],
            })),
          ),
          boosters: o.boosters ?? [],
        },
      };
    };
    const save = async (...m: Row[]): Promise<void> =>
      ok(await call("save_plan($1)", [JSON.stringify(m)]), "saved");
    const plan = async (
      ...a: Parameters<typeof mealJson>
    ): ReturnType<typeof mealJson> => {
      const m = await mealJson(...a);
      await save(m.json);
      return m;
    };
    /** Empty plan, stock, records and lists; products and recipes stay. */
    const clean = async (): Promise<void> => {
      await db.exec(
        "delete from shopping_lists; delete from stock_uses; delete from stock_items; delete from intake_meals; delete from planned_meals; delete from reactions; delete from product_stores; delete from usual_meals; update products set is_staple = false",
      );
    };
    const stock = async (k: ProductKey, o: Row = {}): Promise<unknown> =>
      call("set_stock($1)", [
        JSON.stringify([
          {
            product_id: P(k),
            location: "fridge",
            amount: null,
            unit: null,
            level: null,
            pack_g: null,
            is_rough: false,
            ...o,
          },
        ]),
      ]);
    const grams = (k: ProductKey): Promise<number> =>
      num(
        "select coalesce(sum(est_g), 0) from stock_amounts where product_id = $1",
        [P(k)],
      );
    type Check = {
      state: string;
      need_g: string;
      have_g: string | null;
      reserved_g: string;
      short_g: string;
      source: string;
    };
    const check = async (
      k: string,
      dates = days(today, day(6)),
    ): Promise<Check | undefined> =>
      as(
        "adult1",
        async (tx) =>
          (
            await tx.query<Check>(
              "select * from home_check($1) where product_id = $2",
              [dates, pid.get(k as ProductKey) ?? k],
            )
          ).rows[0],
      );
    type Line = {
      id: string;
      state: "buy" | "check";
      need_g: string;
      bought_g: string;
      checked_at: string | null;
      is_needed: boolean;
      store_name: string | null;
      is_suggested_store: boolean;
      pack_g: string | null;
    };
    const line = async (k: string): Promise<Line | undefined> =>
      as(
        "adult1",
        async (tx) =>
          (
            await tx.query<Line>(
              "select s.* from shopping_lines s join shopping_lists l on l.id = s.list_id where l.closed_at is null and product_id = $1",
              [pid.get(k as ProductKey) ?? k],
            )
          ).rows[0],
      );
    const viewOf = (l: Line | undefined): string =>
      l
        ? lineView({
            state: l.state,
            needG: Number(l.need_g),
            boughtG: Number(l.bought_g),
            checkedAt: l.checked_at,
            isNeeded: l.is_needed,
          })
        : "not on the list";
    type Total = {
      kcal: string | null;
      protein_g: string | null;
      total_carbs_g: string | null;
      kcal_low: string | null;
      protein_low: string | null;
      protein_high: string | null;
      fiber_partial: boolean;
      known: number;
      assumed: number;
      estimated: number;
      unknown: number;
      still_open: number;
      missing_count: number;
      planned_kcal: string | null;
      label: string;
    };
    const total = (w: Who, date: string): Promise<Total> =>
      as("adult1", (tx) =>
        one<Total & Row>(tx, "select * from day_totals($1,$1,$2)", [
          date,
          E(w),
        ]),
      );
    // What the phone sends: the meal as its screen shows it. These helpers expect success; the two-phone tests call the functions directly.
    const ok = (got: unknown, ...want: string[]): void =>
      assert.ok(want.includes(String(got)), `${got} instead of ${want}`);
    const eat = async (
      m: Meal,
      who: "adult1" | "adult2" = "adult1",
    ): Promise<void> =>
      ok(
        await call("confirm_meal($1,$2)", [m.id, JSON.stringify(m.json)], who),
        "confirmed",
        "already",
      );
    /** Two calls never share the same now(). */
    const later = (): Promise<unknown> => new Promise((r) => setTimeout(r, 5));
    const counted = (ago: string): Promise<unknown> =>
      db.query(
        `update stock_items set last_seen_at = now() - interval '${ago}', counted_at = now() - interval '${ago}'`,
      );
    const undo = (m: Meal): Promise<unknown> =>
      call("unconfirm_meal($1)", [m.id]);
    const cancel = async (
      m: Meal,
      who: "adult1" | "adult2" = "adult1",
    ): Promise<void> =>
      ok(
        await call("cancel_meal($1,$2)", [m.id, JSON.stringify(m.json)], who),
        "cancelled",
      );
    const record = async (
      m: Meal | null,
      entries: Row[],
      date: string | null = null,
      slot: Slot | null = null,
    ): Promise<void> =>
      ok(
        await call("record_intake($1,$2,$3,$4,$5)", [
          m?.id ?? null,
          m && JSON.stringify(m.json),
          JSON.stringify(entries),
          date,
          slot,
        ]),
        "recorded",
      );

    const guess = (
      name: string,
      kcal: number,
      protein: number,
      more: Row = {},
    ): Row => ({
      name,
      source: "size",
      kcal_low: kcal * 0.8,
      kcal,
      kcal_high: kcal * 1.2,
      protein_low: protein * 0.6,
      protein_g: protein,
      protein_high: protein * 1.4,
      ...more,
    });

    before(async () => {
      db = make();
      await db.exec(readFileSync(new URL("shim.sql", HERE), "utf8"));
      await db.exec(
        "create schema private; create function private.hook_of_infra() returns int language sql as 'select 1'",
      );
      for (const f of MIGRATIONS) await db.exec(readFileSync(f, "utf8"));
      H1 = (await one<{ id: string }>(db, "select id from households")).id;
      for (const id of Object.values(U))
        await db.query("insert into auth.users values ($1)", [id]);
      await db.query(
        "insert into households (id, name) values ($1, 'Next door')",
        [H2],
      );
      await db.query(
        "insert into household_members (household_id, user_id) values ($1,$2),($1,$3),($4,$5)",
        [H1, U.adult1, U.adult2, H2, U.neighbour],
      );
      await db.query(
        "insert into reference_foods (fdc_id, name, kcal, protein_g, carbs_g, fat_g) values (1,'Chicken, breast, skinless, raw',120,22.5,0,2.6),(2,'Rice, white, dry',355,7,79,1)",
      );
      // Everything below is written by a member through RLS: this is the positive control.
      today = await as(
        "adult1",
        async (tx) =>
          (await one<{ d: string }>(tx, "select private.today()::text d")).d,
      );
      await as("adult1", async (tx) => {
        for (const w of WHO) {
          const t = DAY[w];
          eid.set(
            w,
            (
              await one<{ id: string }>(
                tx,
                "insert into eaters (name, target_mode, user_id) values ($1,$2,$3) returning id",
                [t.name, t.mode, w === "adult1" ? U.adult1 : null],
              )
            ).id,
          );
          await tx.query(
            "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, kcal_max, protein_g) values ($1,'2026-01-01',$2,$3,$4,$5)",
            [
              E(w),
              t.day.kcalMin,
              t.day.kcalTarget,
              t.day.kcalMax,
              t.day.proteinG,
            ],
          );
        }
        for (const k of Object.keys(PRODUCTS) as ProductKey[]) {
          const p = product(k),
            n = p.per100,
            id = randomUUID();
          pid.set(k, id);
          await tx.query("select save_product($1)", [
            JSON.stringify({
              id,
              name: p.name,
              aisle: p.aisle,
              food_group: p.group,
              location: p.location ?? "cupboard",
              nutrition_source: n ? "generic" : "missing",
              nutrition_ref: null,
              per_100g: n && {
                kcal: n.kcal,
                protein_g: n.proteinG,
                carbs_g: n.carbsG,
                fat_g: n.fatG,
                fiber_g: p.fiberG ?? 0,
              },
              density_g_per_ml: p.density ?? null,
              cook_yield: p.cookYield ?? null,
              usable_fraction: p.usable ?? 1,
              pack_g: p.packG ?? null,
              piece_g: p.pieceG ?? null,
              booster_g: p.boosterG ?? null,
              is_supplement: p.supplement ?? false,
              measures:
                k === "egg"
                  ? [{ unit: "piece", grams: 50, source: "reference" }]
                  : [],
            }),
          ]);
        }
        for (const k of Object.keys(RECIPES) as RecipeKey[]) {
          const id = randomUUID();
          rid.set(k, id);
          await tx.query("select save_recipe($1)", [
            JSON.stringify(recipeJson(RECIPES[k], { id })),
          ]);
        }
        for (const s of (
          await tx.query<{ id: string; name: string }>(
            "select id, name from stores",
          )
        ).rows)
          sid.set(s.name, s.id);
      });
    });

    test("access: a member reads every table; the second adult sees the same rows; strangers and the neighbour cannot read, change or add anything", async () => {
      await call("set_stock($1)", [
        JSON.stringify([
          {
            product_id: P("chicken"),
            location: "fridge",
            amount: 1000,
            unit: "g",
          },
        ]),
      ]);
      const m = await plan("chickenRice", today, "dinner", WHO, {
        boosters: [
          { eater_id: E("adult1"), product_id: P("yogurt"), grams: 200 },
        ],
      });
      await call("create_shopping_list($1)", [days(today, day(3))]);
      const riceLine = (await line("rice"))?.id;
      await call("check_item($1, true, null, $2)", [
        riceLine,
        sid.get("Costco"),
      ]);
      await eat(m);
      await plan("stew", day(-1), "dinner", WHO);
      await db.query("update planned_meals set is_settled = false");
      const theirs = (
        await one<{ id: string }>(
          db,
          "select id from stores where household_id = $1 limit 1",
          [H2],
        )
      ).id;
      await assert.rejects(
        call("move_item($1,$2)", [riceLine, theirs]),
        code("P0002"),
        "a store of another household",
      );
      await as("adult1", async (tx) => {
        await tx.query(
          "insert into recipe_ratings (recipe_id, eater_id, rating) values ($1,$2,2)",
          [R("stew"), E("teen")],
        );
        await tx.query(
          "insert into reactions (eater_id, food_group, reaction, from_date, until_date) values ($1,'fish','dislike',$2,$3)",
          [E("adult2"), today, day(3)],
        );
        await tx.query(
          "insert into imports (photo_ids) values (array[gen_random_uuid()])",
        );
        await tx.query("select set_usual_meals($1, $2)", [
          E("teen"),
          JSON.stringify([{ weekday: 1, slot: "lunch", estimate: null }]),
        ]);
        await tx.query(
          "insert into product_aliases (alias, product_id) values ('chicken breast fillet', $1)",
          [P("chicken")],
        );
      });
      for (const t of [
        ...TABLES,
        ...VIEWS,
        "households",
        "household_members",
      ]) {
        const a = await as("adult1", (tx) =>
            one<{ n: number }>(tx, `select count(*)::int n from ${t}`),
          ),
          b = await as("adult2", (tx) =>
            one<{ n: number }>(tx, `select count(*)::int n from ${t}`),
          );
        assert.ok(a.n > 0, `${t} is empty: the seed does not cover it`);
        assert.equal(a.n, b.n);
      }
      for (const who of ["outsider", "neighbour"] as const) {
        for (const t of TABLES) {
          assert.equal(
            (
              await as(who, (tx) =>
                one<{ n: number }>(
                  tx,
                  `select count(*)::int n from ${t} where household_id = $1`,
                  [H1],
                ),
              )
            ).n,
            0,
            t,
          );
          assert.equal(
            (
              await as(who, (tx) =>
                tx.query(
                  `update ${t} set household_id = household_id where household_id = $1 returning 1`,
                  [H1],
                ),
              )
            ).rows.length,
            0,
            t,
          );
          assert.equal(
            (
              await as(who, (tx) =>
                tx.query(
                  `delete from ${t} where household_id = $1 returning 1`,
                  [H1],
                ),
              )
            ).rows.length,
            0,
            t,
          );
          const row = (
            await db.query<{ j: Row }>(
              `select to_jsonb(x) j from ${t} x where household_id = $1 limit 1`,
              [H1],
            )
          ).rows[0];
          assert.ok(row);
          const cols = Object.keys(row.j).filter(
            (c) => row.j[c] !== null && c !== "source_key",
          );
          await assert.rejects(
            as(who, (tx) =>
              tx.query(
                `insert into ${t} (${cols}) select ${cols} from jsonb_populate_record(null::${t}, $1)`,
                [JSON.stringify(row.j)],
              ),
            ),
            code("42501"),
            t,
          );
        }
        for (const v of VIEWS)
          assert.equal(
            (await as(who, (tx) => tx.query(`select 1 from ${v}`))).rows.length,
            0,
            v,
          );
        for (const f of [
          "home_check(array[$1::date])",
          "day_totals($1, $1)",
          "day_slots($1, $1)",
        ])
          assert.equal(
            (await as(who, (tx) => tx.query(`select 1 from ${f}`, [today])))
              .rows.length,
            0,
            f,
          );
        const seen = JSON.stringify(m.json);
        for (const f of [
          "unconfirm_meal($1)",
          "confirm_meal($1, $2)",
          "record_intake($1, $2, '[]')",
          "cancel_meal($1, $2)",
          "cancel_for_eater($1, $2, $1)",
        ])
          assert.equal(
            (
              await as(who, (tx) =>
                one<{ r: string }>(
                  tx,
                  `select ${f} r`,
                  f.includes("$2") ? [m.id, seen] : [m.id],
                ),
              )
            ).r,
            "not_found",
            f,
          );
        assert.equal(
          (
            await as(who, (tx) =>
              one<{ r: string }>(tx, "select replace_meal($1, $1) r", [seen]),
            )
          ).r,
          "not_found",
        );
        assert.equal(
          (
            await as(who, (tx) =>
              one<{ r: number }>(tx, "select settle_past_meals() r"),
            )
          ).r,
          0,
        );
        await assert.rejects(
          as(who, (tx) =>
            tx.query("select move_item($1,$2)", [riceLine, sid.get("Costco")]),
          ),
          code("P0002"),
        );
        await assert.rejects(
          as(who, (tx) =>
            tx.query("select set_usual_meals($1, '[]')", [E("teen")]),
          ),
          code("P0002"),
        );
      }
      assert.equal(
        await num(
          "select count(*) from intake_meals where planned_meal_id = $1",
          [m.id],
        ),
        3,
        "untouched by the attempts above",
      );
      await assert.rejects(
        as("outsider", (tx) =>
          tx.query("select save_recipe($1)", [
            JSON.stringify(recipeJson(RECIPES.stew)),
          ]),
        ),
        code("42501"),
      );
      await clean();
    });
    test("access: infra's check of every table finds nothing; anon can call no function, members can call all of them", async () => {
      assert.deepEqual(
        (await db.query(readFileSync(new URL("every_table.sql", HERE), "utf8")))
          .rows,
        [],
      );
      for (const t of [
        ...TABLES,
        ...VIEWS,
        "households",
        "household_members",
        "reference_foods",
      ])
        await assert.rejects(
          as("anon", (tx) => tx.query(`select 1 from ${t}`)),
          code("42501"),
          t,
        );
      const f = (
        await db.query<{ f: string; anon: boolean; member: boolean }>(
          "select p.oid::regprocedure::text f, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') member from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prorettype <> 'trigger'::regtype",
        )
      ).rows;
      assert.ok(f.length > 30);
      assert.deepEqual(
        f.filter((x) => x.anon),
        [],
      );
      assert.deepEqual(
        f.filter((x) => !x.member).map((x) => x.f),
        ["private.hook_of_infra()"],
        "the login hooks stay closed",
      );
    });
    test("access: a member cannot add members, create households or move a row to another household; photos and generic foods follow the same rule", async () => {
      await assert.rejects(
        as("adult1", (tx) =>
          tx.query("insert into household_members values ($1,$2)", [
            H1,
            U.outsider,
          ]),
        ),
        code("42501"),
      );
      await assert.rejects(
        as("adult1", (tx) =>
          tx.query("insert into households (name) values ('x')"),
        ),
        code("42501"),
      );
      await assert.rejects(
        as("adult1", (tx) =>
          tx.query("update products set household_id = $1", [H2]),
        ),
        code("42501"),
      );
      const put = (who: keyof typeof U, name: string): Promise<unknown> =>
        as(who, (tx) =>
          tx.query(
            "insert into storage.objects (bucket_id, name) values ('imports', $1)",
            [name],
          ),
        );
      await put("adult1", `${randomUUID()}/full.jpg`);
      await assert.rejects(put("adult1", "x/full.jpg"), code("42501"));
      await assert.rejects(
        put("outsider", `${randomUUID()}/full.jpg`),
        code("42501"),
      );
      assert.equal(
        (await as("adult2", (tx) => tx.query("select 1 from storage.objects")))
          .rows.length,
        1,
      );
      assert.equal(
        (
          await as("outsider", (tx) =>
            tx.query("select 1 from storage.objects"),
          )
        ).rows.length,
        0,
      );
      const q =
        "select fdc_id from reference_foods where search @@ websearch_to_tsquery('english', 'raw chicken breasts')";
      assert.deepEqual((await as("adult1", (tx) => tx.query(q))).rows, [
        { fdc_id: 1 },
      ]);
      assert.equal((await as("outsider", (tx) => tx.query(q))).rows.length, 0);
      await assert.rejects(
        as("adult1", (tx) => tx.query("update reference_foods set kcal = 1")),
        code("42501"),
      );
    });

    test("macros: SQL and TypeScript agree; a product without nutrition is counted, not guessed", async () => {
      for (const k of Object.keys(RECIPES) as RecipeKey[]) {
        const rows = (
            await db.query<
              Record<
                | "cooked_g"
                | "kcal"
                | "protein_g"
                | "carbs_g"
                | "fat_g"
                | "missing_count",
                string
              >
            >(
              "select * from component_nutrition where recipe_id = $1 order by position",
              [R(k)],
            )
          ).rows,
          r: SeedRecipe = RECIPES[k];
        r.components.forEach((c, i) => {
          const t = componentTotals(c),
            v = rows[i];
          assert.ok(v);
          for (const [a, b] of [
            [t.cookedG, v.cooked_g],
            [t.totals.kcal, v.kcal],
            [t.totals.proteinG, v.protein_g],
            [t.totals.carbsG, v.carbs_g],
            [t.totals.fatG, v.fat_g],
            [t.missing, v.missing_count],
          ] as const)
            near(a, Number(b), 0.01, `${k}/${c.name}`);
        });
      }
      assert.equal(
        await num(
          "select missing_count from recipe_nutrition where recipe_id = $1",
          [R("pasta")],
        ),
        1,
      );
      for (const [need, pack] of [
        [835, 680],
        [715, 680],
        [0, 460],
        [2720, 2720],
        [100, null],
      ] as const)
        assert.equal(
          await num("select private.buy_g($1,$2)", [need, pack]),
          buyAmount(need, pack),
        );
    });
    test("nutrition source: better or equal replaces, weaker does not unless forced; upcoming meals follow, past, cooked and eaten ones never change", async () => {
      await clean();
      const past = await plan("chickenRice", day(-3), "dinner", WHO),
        cooked = await plan("chickenRice", today, "lunch", WHO),
        next = await plan("chickenRice", day(1), "dinner", WHO);
      await eat(cooked);
      const protein = (id: string): Promise<number> =>
          num(
            "select protein_g from planned_components where planned_meal_id = $1 and position = 0",
            [id],
          ),
        eaten = (): Promise<number> =>
          num("select sum(protein_g) from intake_items");
      const before = [
          await protein(past.id),
          await protein(cooked.id),
          await eaten(),
        ],
        was = await protein(next.id);
      const set = (
        source: string,
        p: number,
        force = false,
      ): Promise<unknown> =>
        call("set_product_nutrition($1,$2,$3,'fdc:1',$4)", [
          P("chicken"),
          source,
          JSON.stringify({ kcal: 150, protein_g: p, carbs_g: 0, fat_g: 3 }),
          force,
        ]);
      assert.equal(await set("label", 30), true);
      assert.equal(await set("label", 30), true);
      assert.ok((await protein(next.id)) > was + 5);
      assert.deepEqual(
        [await protein(past.id), await protein(cooked.id), await eaten()],
        before,
        "while the product says 30",
      );
      assert.equal(await set("database", 10), false);
      assert.equal(
        await num("select protein_g from products where id = $1", [
          P("chicken"),
        ]),
        30,
      );
      assert.equal(await set("generic", 22.5, true), true);
      assert.deepEqual(
        [await protein(past.id), await protein(cooked.id), await eaten()],
        before,
      );
      await call("set_product_nutrition($1,'generic',$2)", [
        P("chicken"),
        JSON.stringify({ kcal: 120, protein_g: 22.5, carbs_g: 0, fat_g: 2.6 }),
      ]);
    });
    test("recipes: parts keep their id through edits; a used recipe or product cannot be deleted; same page is recognised; AI has no source", async () => {
      await clean();
      const r = RECIPES.chickenRice,
        id = R("chickenRice"),
        save = (c: SeedRecipe, ids: string[]): Promise<unknown> =>
          call("save_recipe($1,$2)", [
            JSON.stringify(recipeJson(c, {}, ids)),
            id,
          ]);
      const parts = async (): Promise<{ id: string; name: string }[]> =>
        (
          await db.query<{ id: string; name: string }>(
            "select id, name from recipe_components where recipe_id = $1 order by position",
            [id],
          )
        ).rows;
      const [chicken, rice, salad] = await parts();
      assert.ok(chicken && rice && salad);
      const [c, ri, sa] = r.components;
      assert.ok(c && ri && sa);
      const m = await plan("chickenRice", day(3), "dinner", ["adult1"]);
      await save({ ...r, servings: 4 }, [chicken.id, rice.id, salad.id]);
      assert.deepEqual(await parts(), [chicken, rice, salad]);
      await save({ ...r, components: [sa, ri] }, [salad.id, rice.id]);
      await as("adult1", (tx) =>
        tx.query("select * from refresh_planned_nutrition($1)", [[id]]),
      );
      assert.deepEqual(await parts(), [salad, rice]);
      assert.deepEqual(
        (
          await db.query(
            "select name, recipe_component_id is not null linked from planned_components where planned_meal_id = $1 order by position",
            [m.id],
          )
        ).rows,
        [
          { name: "Chicken", linked: false },
          { name: "Rice", linked: true },
          { name: "Salad", linked: true },
        ],
      );
      await assert.rejects(
        save(r, [
          (
            await one<{ id: string }>(
              db,
              "select id from recipe_components where recipe_id = $1",
              [R("stew")],
            )
          ).id,
        ]),
        code("P0002"),
      );
      await assert.rejects(
        as("adult1", (tx) =>
          tx.query("delete from recipes where id = $1", [id]),
        ),
        code("23503", "23001"),
      );
      await assert.rejects(
        as("adult1", (tx) =>
          tx.query("delete from products where id = $1", [P("rice")]),
        ),
        code("23503", "23001"),
      );
      await save(r, [randomUUID(), rice.id, salad.id]);
      assert.equal((await parts())[0]?.name, "Chicken");
      const web = randomUUID(),
        page = "https://www.example.com/Recipes/soup/?utm_source=x&id=7#step-2";
      await call("save_recipe($1)", [
        JSON.stringify(
          recipeJson(RECIPES.soup, {
            id: web,
            source_type: "link",
            source_url: page,
            source_site: "example.com",
            stated_per_serving: [{ nutrient: "protein", amount: 9 }],
          }),
        ),
      ]);
      const find = (u: string): Promise<unknown> =>
        as("adult1", async (tx) =>
          (
            await tx.query<{ id: string }>(
              "select id from find_recipe_by_url($1)",
              [u],
            )
          ).rows.map((x) => x.id),
        );
      for (const u of [
        page,
        "http://example.com/recipes/soup?id=7",
        "https://example.com/recipes/soup/?id=7&utm_medium=y&fbclid=1",
      ])
        assert.deepEqual(await find(u), [web], u);
      for (const u of [
        "https://example.com/recipes/soup?id=8",
        "https://example.com/recipes",
      ])
        assert.deepEqual(await find(u), [], u);
      for (const bad of [
        { source_type: "ai", source_url: page },
        { source_type: "link" },
        { source_type: "link", source_url: "javascript:alert(1)" },
      ])
        await assert.rejects(
          call("save_recipe($1)", [
            JSON.stringify(
              recipeJson(RECIPES.soup, { id: randomUUID(), ...bad }),
            ),
          ]),
          code("23514"),
        );
      await db.query("delete from recipes where id = $1", [web]);
    });

    test("first run: empty database, the migrations, a member, setup, and the first plan", async () => {
      const real = db,
        realToday = today;
      db = make();
      try {
        await db.exec(readFileSync(new URL("shim.sql", HERE), "utf8"));
        await db.exec("create schema private");
        for (const f of MIGRATIONS) await db.exec(readFileSync(f, "utf8"));
        assert.deepEqual(
          (await db.query("select name, timezone from households")).rows,
          [{ name: "Home", timezone: "America/Los_Angeles" }],
          "exactly one, which is what snippet B and the local seed expect",
        );
        assert.deepEqual(
          (
            await db.query("select name from stores order by position")
          ).rows.map((r) => (r as { name: string }).name),
          ["Whole Foods", "Safeway", "Trader Joe's", "Costco"],
        );
        await db.exec(readFileSync(HOUSEHOLD, "utf8"));
        assert.equal(
          await num("select count(*) from households"),
          1,
          "twice is once",
        );
        assert.equal(await num("select count(*) from eaters"), 0);
        for (const id of [U.adult1, U.adult2])
          await db.query("insert into auth.users values ($1)", [id]);
        const ids = WHO.map(() => randomUUID()),
          target = (w: Who): SetupEater["target"] => ({
            ...DAY[w].day,
            carbsG: null,
            fatG: null,
            fiberG: null,
            reviewOn: null,
          }),
          usualLunch = guessMeal("normal", DAY.teen.day, "lunch", "Canteen");
        const input = WHO.map((w, i) =>
            SetupEater.parse({
              id: ids[i],
              name: DAY[w].name,
              isMe: i === 0,
              targetMode: DAY[w].mode,
              target: w === "adult2" ? null : target(w),
              usuallyAway:
                w === "teen"
                  ? [1, 2, 3, 4, 5].map((weekday) => ({
                      weekday,
                      slot: "lunch",
                      estimate: usualLunch,
                    }))
                  : [],
            }),
          ),
          p = [JSON.stringify(setupJson(input))];
        assert.equal(await call("setup_eaters($1)", p), "not_a_member");
        assert.equal(await num("select count(*) from eaters"), 0);
        await db.query(
          "insert into household_members (household_id, user_id) select h.id, u.id from households h cross join auth.users u",
        );
        await assert.rejects(
          call("setup_eaters($1)", [
            JSON.stringify(
              setupJson([
                ...input.slice(0, 2),
                {
                  ...input[2],
                  target: { ...target("teen"), kcalMin: 1 },
                } as SetupEater,
              ]),
            ),
          ]),
          code("23514"),
        );
        assert.equal(
          await num("select count(*) from eaters"),
          0,
          "all or nothing",
        );
        assert.equal(await call("setup_eaters($1)", p), "created");
        assert.equal(await call("setup_eaters($1)", p), "already_set_up");
        assert.equal(
          await call(
            "setup_eaters($1)",
            [
              JSON.stringify(
                setupJson(input.map((e) => ({ ...e, id: randomUUID() }))),
              ),
            ],
            "adult2",
          ),
          "already_set_up",
        );
        assert.deepEqual(
          (
            await db.query(
              "select name, user_id, target_mode, position from eaters order by position",
            )
          ).rows,
          WHO.map((w, i) => ({
            name: DAY[w].name,
            user_id: i === 0 ? U.adult1 : null,
            target_mode: DAY[w].mode,
            position: i,
          })),
        );
        assert.equal(
          await num("select count(*) from eater_targets"),
          2,
          "a target can wait",
        );
        assert.equal(await num("select count(*) from usual_meals"), 5);
        const e2 = SetupEater.parse(input[2]);
        assert.deepEqual(
          (
            await one<{ estimate: Row }>(
              db,
              "select estimate from usual_meals where weekday = 1",
            )
          ).estimate,
          guessJson(usualLunch),
        );
        assert.equal(e2.usuallyAway.length, 5);
        today = String(await call("private.today()::text"));
        const prod = randomUUID(),
          rec = randomUUID(),
          part = randomUUID(),
          id = randomUUID();
        await call("save_product($1)", [
          JSON.stringify({
            id: prod,
            name: "Lentils",
            nutrition_source: "generic",
            per_100g: {
              kcal: 350,
              protein_g: 24,
              carbs_g: 50,
              fat_g: 1,
              fiber_g: 11,
            },
            cook_yield: 2.5,
          }),
        ]);
        await call("save_recipe($1)", [
          JSON.stringify({
            id: rec,
            title: "Lentils",
            servings: 3,
            slots: ["dinner"],
            tags: [],
            steps: [{ title: null, text: "Cook.", minutes: null }],
            components: [
              {
                id: part,
                name: "Lentils",
                role: "mixed",
                ingredients: [{ product_id: prod, grams: 300, unit: "g" }],
              },
            ],
          }),
        ]);
        const meal = PlannedMealInput.parse({
          id,
          date: today,
          slot: "dinner",
          recipeId: rec,
          title: "Lentils",
          leftoverOf: null,
          isPinned: false,
          extraServings: 0,
          expected: null,
          eaters: ids.map((eaterId) => ({
            eaterId,
            status: "eating",
            estimate: null,
          })),
          boosters: [{ eaterId: ids[0], productId: prod, grams: 30 }],
          components: [
            {
              recipeComponentId: part,
              position: 0,
              name: "Lentils",
              role: "mixed",
              batchFactor: 1,
              cookedG: 750,
              cookedGMeasured: true,
              kcal: 140,
              proteinG: 9.6,
              carbsG: 20,
              fatG: 0.4,
              fiberG: 4.4,
              fiberPartial: true,
              missingCount: 2,
            },
          ],
          portions: ids.map((eaterId) => ({
            position: 0,
            eaterId,
            grams: 250,
            isLocked: true,
          })),
        });
        assert.equal(
          await call("save_plan($1)", [JSON.stringify([planJson(meal)])]),
          "saved",
        );
        const {
            id: _i,
            household_id: _h,
            planned_meal_id: _p,
            ...c
          } = (
            await one<{ j: Row }>(
              db,
              "select to_jsonb(x) j from planned_components x",
            )
          ).j,
          want = Object.fromEntries(
            Object.entries(meal.components[0] ?? {}).map(([k, v]) => [
              snake(k),
              v,
            ]),
          );
        assert.deepEqual(c, want, "every field of a part arrives");
        const seen = MealSeen.parse({
            recipeId: rec,
            title: "Lentils",
            date: today,
            slot: "dinner",
            status: "planned",
          }),
          entry = IntakeEntry.parse({
            eaterId: ids[2],
            status: "elsewhere",
            title: null,
            note: "Late",
            items: [usualLunch],
          });
        assert.equal(
          await call("record_intake($1,$2,$3)", [
            id,
            JSON.stringify(seenJson(seen)),
            JSON.stringify(entriesJson([entry])),
          ]),
          "recorded",
        );
        const item = (
          await one<{ j: Row }>(db, "select to_jsonb(x) j from intake_items x")
        ).j;
        for (const [k, v] of Object.entries(
          guessJson(MealGuess.parse(usualLunch)) as Row,
        ))
          assert.deepEqual(item[k], v, k);
        assert.equal(
          await call(
            "confirm_meal($1,$2)",
            [id, JSON.stringify(seenJson(seen))],
            "adult2",
          ),
          "confirmed",
        );
        assert.equal(await num("select count(*) from intake_meals"), 3);
        assert.equal(
          (await call("create_shopping_list($1)", [[today]])) !== null,
          true,
        );
      } finally {
        db = real;
        today = realToday;
      }
    });
    test("plan: saved portions add up to what the app computed; saving again changes nothing; two dinners trade places", async () => {
      await clean();
      const a = await plan("chickenRice", day(1), "dinner", WHO, {
          boosters: [
            { eater_id: E("adult1"), product_id: P("yogurt"), grams: 200 },
          ],
        }),
        b = await plan("stew", day(2), "dinner", WHO);
      await save(a.json, b.json);
      assert.equal(await num("select count(*) from planned_meals"), 2);
      near(
        Number((await total("adult1", day(1))).planned_kcal),
        (a.portions[0]?.total.kcal ?? 0) +
          macrosOf(product("yogurt").per100 as Macros, 200).kcal,
        1,
        "planned kcal",
      );
      assert.equal((await total("adult1", day(1))).label, "planned");
      for (let i = 0; i < 2; i++)
        await save(
          { ...a.json, date: day(2), expected: a.json },
          { ...b.json, date: day(1), expected: b.json },
        );
      assert.equal(
        await num(
          "select count(*) from planned_meal_eaters where planned_meal_id = $1 and date = $2",
          [a.id, day(2)],
        ),
        3,
      );
      assert.equal(
        await num("select count(*) from portions where planned_meal_id = $1", [
          a.id,
        ]),
        9,
      );
      const clash = await mealJson("soup", day(1), "dinner", ["teen"]);
      await assert.rejects(
        save(clash.json),
        code("23505"),
        "one person cannot have two dinners",
      );
    });
    test("replace: replaced, already done, changed by someone else, already eaten, gone; the reaction is stored once and is separate from the rating", async () => {
      await clean();
      const m = await plan("chickenRice", day(1), "dinner", WHO),
        stew = await mealJson("stew", day(1), "dinner", WHO, { id: m.id }),
        pasta = await mealJson("pasta", day(1), "dinner", WHO, { id: m.id });
      const reaction = {
        id: randomUUID(),
        eater_id: E("teen"),
        recipe_id: R("chickenRice"),
        from_date: today,
        until_date: day(5),
      };
      const go = (
        x: Row,
        who: "adult1" | "adult2" = "adult1",
      ): Promise<unknown> =>
        call(
          "replace_meal($1,$2,$3)",
          [JSON.stringify(m.json), JSON.stringify(x), JSON.stringify(reaction)],
          who,
        );
      assert.equal(await go(stew.json), "replaced");
      assert.equal(await go(stew.json), "already");
      assert.equal(await go(pasta.json, "adult2"), "changed_by_someone_else");
      assert.equal(
        await num(
          "select count(*) from planned_components where planned_meal_id = $1",
          [m.id],
        ),
        1,
      );
      assert.equal(await num("select count(*) from reactions"), 1);
      assert.equal(
        await num("select count(*) from recipe_ratings where recipe_id = $1", [
          R("chickenRice"),
        ]),
        0,
      );
      assert.equal(await go({ ...pasta.json, id: randomUUID() }), "not_found");
      await eat(stew);
      assert.equal(
        await call("replace_meal($1,$2)", [
          JSON.stringify(stew.json),
          JSON.stringify(pasta.json),
        ]),
        "already_eaten",
      );
      assert.equal(
        await call("save_plan($1)", [JSON.stringify([pasta.json])]),
        "already_eaten",
      );
    });
    test("cancel for everyone: twice is harmless, the list shrinks, food already bought stays at home, leftovers of it become a real meal", async () => {
      await clean();
      const alone = await mealJson("chickenRice", day(2), "lunch", ["adult1"]),
        src = await plan("chickenRice", day(1), "dinner", WHO, { extra: 1 }),
        left = await plan("chickenRice", day(2), "lunch", ["adult1"], {
          leftoverOf: src.id,
        });
      await plan("pasta", day(3), "dinner", WHO);
      await call("create_shopping_list($1)", [days(today, day(5))]);
      const both = Number((await check("chicken"))?.need_g);
      await call("check_item($1, true)", [(await line("chicken"))?.id]);
      const home = await grams("chicken");
      assert.ok(home >= both);
      await cancel(src);
      await cancel(src, "adult2");
      assert.equal(await grams("chicken"), home, "bought food stays in stock");
      assert.equal(viewOf(await line("chicken")), "done");
      const factor = Number((alone.json.components as Row[])[0]?.batch_factor);
      near(
        Number((await check("chicken"))?.need_g),
        600 * factor,
        1,
        "the leftover lunch is now cooked on its own",
      );
      assert.ok(factor > 0.2);
      await cancel(left);
      assert.equal(viewOf(await line("rice")), "not on the list");
      assert.equal(viewOf(await line("pasta")), "open");
      assert.equal(await check("chicken"), undefined);
    });
    test("leftovers: buying counts them once; dropping the leftover lunch makes the first meal smaller; eaten before it is cooked is not a leftover", async () => {
      await clean();
      const src = await plan("chickenRice", day(1), "dinner", WHO),
        plain = Number((await check("chicken"))?.need_g);
      const big = await mealJson("chickenRice", day(1), "dinner", WHO, {
          id: src.id,
          extra: 1,
        }),
        left = await mealJson("chickenRice", day(2), "lunch", ["adult2"], {
          leftoverOf: src.id,
        });
      await save(big.json, left.json);
      near(
        Number((await check("chicken"))?.need_g),
        plain + 200,
        1,
        "one extra serving",
      );
      await cancel(left);
      const after = Number((await check("chicken"))?.need_g);
      assert.ok(after < plain + 200 && after >= plain - 1, String(after));
      assert.equal(
        await num("select extra_servings from planned_meals where id = $1", [
          src.id,
        ]),
        0,
      );
      const early = await mealJson(
        "chickenRice",
        today,
        "breakfast",
        ["adult2"],
        { leftoverOf: src.id },
      );
      await save(early.json);
      assert.equal(
        await num(
          "select count(*) from planned_meals where leftover_of is not null",
        ),
        0,
      );
    });
    test("cancel for one person: others keep their plates, cooking shrinks like in the app, twice is harmless, the last one cancels the meal", async () => {
      await clean();
      const m = await plan("chickenRice", day(1), "dinner", WHO),
        rest = m.portions.filter((p) => p.eaterId !== "adult2"),
        part = m.cs[0];
      assert.ok(part);
      const plates = (): Promise<number> =>
          num(
            "select sum(grams) from portions where planned_meal_id = $1 and eater_id <> $2",
            [m.id, E("adult2")],
          ),
        was = await plates();
      for (const who of ["adult1", "adult2"] as const)
        assert.equal(
          await call(
            "cancel_for_eater($1,$2,$3,$4)",
            [
              m.id,
              JSON.stringify(m.json),
              E("adult2"),
              JSON.stringify(guess("Pub", 650, 25)),
            ],
            who,
          ),
          "cancelled",
        );
      const want = cookAmount(part, part.servingG * 3, rest, 0);
      near(
        await num(
          "select cooked_g from planned_components where planned_meal_id = $1 and position = 0",
          [m.id],
        ),
        want.cookedG,
        0.2,
        "cooked",
      );
      near(
        Number((await check("chicken"))?.need_g),
        600 * want.batchFactor,
        1,
        "to buy",
      );
      assert.equal(await plates(), was);
      const t = await total("adult2", day(1));
      assert.equal(Number(t.planned_kcal), 650);
      assert.equal(
        t.kcal,
        null,
        "an estimate made in advance is not eaten yet",
      );
      await save(m.json);
      assert.equal(
        await num(
          "select count(*) from planned_meal_eaters where planned_meal_id = $1 and status = 'eating'",
          [m.id],
        ),
        3,
        "back at the table",
      );
      for (const w of WHO)
        await call("cancel_for_eater($1,$2,$3)", [
          m.id,
          JSON.stringify(m.json),
          E(w),
        ]);
      assert.equal(
        (
          await one<{ status: string }>(
            db,
            "select status from planned_meals where id = $1",
            [m.id],
          )
        ).status,
        "cancelled",
      );
      assert.equal(await check("chicken"), undefined);
    });
    test("weigh the pot: same shares and macros, new grams, same rule as in the app", async () => {
      await clean();
      const m = await plan("chickenRice", today, "dinner", WHO),
        c = await one<{ id: string; cooked_g: string }>(
          db,
          "select id, cooked_g from planned_components where planned_meal_id = $1 and position = 1",
          [m.id],
        ),
        k = (await total("teen", today)).planned_kcal,
        part = m.cs[1];
      assert.ok(part);
      await call("weigh_component($1,$2,false)", [c.id, 700]);
      near(
        Number((await total("teen", today)).planned_kcal),
        Number(k),
        3,
        "macros stay",
      );
      await call("weigh_component($1,$2,false)", [c.id, 700], "adult2");
      near(
        Number((await total("teen", today)).planned_kcal),
        Number(k),
        3,
        "weighed twice",
      );
      const teen = m.portions[2]?.grams[part.id] ?? 0,
        app = reweigh(
          { cookedG: Number(c.cooked_g), per100g: part.per100g },
          700,
          { teen },
        );
      near(
        await num(
          "select grams from portions where planned_component_id = $1 and eater_id = $2",
          [c.id, E("teen")],
        ),
        app.portionG.teen ?? 0,
        0.5,
        "the plate, to the gram",
      );
      const touched = (): Promise<number> =>
          num(
            "select count(*) from planned_meals where id = $1 and updated_at > now() - interval '1 hour'",
            [m.id],
          ),
        old = async (): Promise<void> => {
          await db.exec(
            "alter table planned_meals disable trigger planned_meals_touch; update planned_meals set updated_at = now() - interval '1 day'; alter table planned_meals enable trigger planned_meals_touch",
          );
          assert.equal(await touched(), 0);
        };
      await old();
      for (const who of ["adult1", "adult2"] as const)
        await call("weigh_component($1,$2)", [c.id, 700], who);
      assert.equal(await touched(), 1, "the other phone hears about it");
      await old();
      await as("adult1", (tx) =>
        tx.query("select * from refresh_planned_nutrition($1)", [
          [R("chickenRice")],
        ]),
      );
      assert.equal(await touched(), 1, "new nutrition too");
      const w = await one<{ id: string; g: string; f: string }>(
        db,
        "select rc.id, rc.cooked_weight_g g, pc.batch_factor f from recipe_components rc join planned_components pc on pc.recipe_component_id = rc.id where pc.id = $1",
        [c.id],
      );
      near(
        Number(w.g),
        700 / Number(w.f),
        0.2,
        "the recipe remembers its real yield",
      );
      await db.query(
        "update recipe_components set cooked_weight_g = null where id = $1",
        [w.id],
      );
    });

    test("confirm: one tap for all, stock goes down once even if tapped twice from two phones; undo puts it back", async () => {
      await clean();
      await stock("chicken", { amount: 2000, unit: "g" });
      await stock("yogurt", { amount: 1, unit: "pack" });
      await stock("egg", { amount: 12, unit: "piece" });
      const m = await plan("chickenRice", today, "dinner", WHO, {
          boosters: [
            { eater_id: E("adult1"), product_id: P("yogurt"), grams: 200 },
          ],
        }),
        need = Number((await check("chicken"))?.need_g);
      await record(m, [
        {
          eater_id: E("teen"),
          status: "changed",
          items: [
            {
              planned_component_id: (
                await one<{ id: string }>(
                  db,
                  "select id from planned_components where planned_meal_id = $1 and position = 0",
                  [m.id],
                )
              ).id,
              grams: 100,
            },
            { product_id: P("egg"), grams: 100 },
            guess("Slice of cake", 350, 4),
          ],
        },
      ]);
      near(
        await grams("chicken"),
        2000 - need,
        1,
        "cooked once somebody ate it",
      );
      assert.equal(await grams("egg"), 500);
      for (const who of ["adult1", "adult2", "adult1"] as const)
        await eat(m, who);
      near(await grams("chicken"), 2000 - need, 1, "deducted once");
      near(await grams("yogurt"), 707, 1, "booster once");
      assert.equal(await num("select count(*) from intake_meals"), 3);
      assert.equal(
        await num("select amount from stock_items where product_id = $1", [
          P("egg"),
        ]),
        10,
        "pieces stay pieces",
      );
      assert.equal(
        (
          await one<{ status: string }>(
            db,
            "select status from intake_meals where eater_id = $1",
            [E("teen")],
          )
        ).status,
        "changed",
        "an earlier entry is not overwritten",
      );
      assert.deepEqual(
        (
          await db.query(
            "select kind from intake_items i join intake_meals m on m.id = i.intake_meal_id where eater_id = $1 order by position",
            [E("teen")],
          )
        ).rows,
        [{ kind: "part" }, { kind: "extra" }, { kind: "estimate" }],
      );
      for (let i = 0; i < 2; i++)
        await record(m, [{ eater_id: E("teen"), status: "as_planned" }]);
      assert.equal(await num("select count(*) from intake_meals"), 3);
      assert.equal(
        await grams("egg"),
        600,
        "correcting the record returns the eggs",
      );
      near(
        await num(
          "select sum(kcal) from intake_items i join intake_meals m on m.id = i.intake_meal_id where eater_id = $1",
          [E("teen")],
        ),
        m.portions[2]?.total.kcal ?? 0,
        1,
        "eaten as planned",
      );
      await undo(m);
      await undo(m);
      near(await grams("chicken"), 2000, 1, "put back");
      near(await grams("yogurt"), 907, 1, "put back");
      assert.equal(await num("select count(*) from intake_meals"), 0);
      await record(m, [
        {
          eater_id: E("teen"),
          status: "changed",
          items: [{ product_id: P("egg"), grams: 100 }],
        },
      ]);
      await eat(m);
      await undo(m);
      assert.deepEqual(
        (await db.query("select status from intake_meals")).rows,
        [{ status: "changed" }],
        "undo keeps what was entered by hand",
      );
      near(await grams("chicken"), 2000 - need, 1, "so the meal was cooked");
      assert.equal(await grams("egg"), 500);
    });
    test("confirm with little or uncounted stock: never below zero, a guess counts as half, a big use asks for a look, undo restores it exactly", async () => {
      await clean();
      await stock("chicken", { amount: 100, unit: "g" });
      await stock("rice", { location: "cupboard" });
      await stock("tomato", { location: "cupboard" });
      const row = (k: ProductKey): Promise<Row> =>
        one(
          db,
          "select s.amount, s.level, a.est_g, a.low_g::float8 low, a.is_stale from stock_items s join stock_amounts a using (id) where s.product_id = $1",
          [P(k)],
        );
      assert.deepEqual(
        await row("rice"),
        {
          amount: "907.00",
          level: null,
          est_g: "907.00",
          low: 453.5,
          is_stale: false,
        },
        "one 907 g bag is a guess, and half of it counts",
      );
      assert.deepEqual(
        [(await row("tomato")).amount, (await row("tomato")).low],
        [null, 250],
        "no pack size known",
      );
      const m = await plan("chickenRice", today, "dinner", WHO),
        needs = Number((await check("rice"))?.need_g),
        before = [await row("rice"), await row("tomato")];
      assert.equal((await check("rice"))?.state, "have");
      assert.equal(Number((await check("rice"))?.have_g), 907);
      await eat(m);
      assert.equal(await grams("chicken"), 0);
      const r = await row("rice");
      near(Number(r.amount), 907 - needs, 0.2, "what is left of the guess");
      near(Number(r.low), 453.5 - needs, 0.2, "lower bound");
      assert.equal(
        r.is_stale,
        false,
        "a small use changes nothing on the screen",
      );
      await undo(m);
      assert.deepEqual([await row("rice"), await row("tomato")], before);
      await db.query(
        "update stock_items set at_least_g = 100 where product_id = $1",
        [P("rice")],
      );
      await eat(m);
      assert.deepEqual(
        [(await row("rice")).low, (await row("rice")).is_stale],
        [0, true],
        "most of it is gone: look first",
      );
      await plan("chickenRice", day(1), "dinner", WHO);
      assert.equal((await check("rice"))?.state, "check");
      await stock("rice", { location: "cupboard" });
      assert.equal((await check("rice"))?.state, "have", "seen again");
      await undo(m);
      assert.equal(
        (await row("rice")).low,
        453.5,
        "undoing an earlier meal adds nothing to what was seen since",
      );
    });
    test("day totals: a past meal nobody touched counts as planned; elsewhere counts as a normal meal; unknown is never zero; skipped is", async () => {
      await clean();
      const d = day(-1),
        normal = guessMeal("normal", DAY.adult1.day, "lunch", "x");
      assert.deepEqual(
        [
          (await total("teen", d)).label,
          (await total("teen", d)).kcal,
          (await total("teen", d)).unknown,
        ],
        ["unknown", null, 3],
        "a day without plan or record stays empty",
      );
      const dinner = await plan("chickenRice", d, "dinner", WHO);
      let t = await total("adult1", d);
      const eaten = Number(t.kcal),
        protein = Number(t.protein_g);
      assert.deepEqual(
        [t.label, t.known, t.assumed, t.estimated, t.unknown, t.planned_kcal],
        ["at_least", 1, 1, 0, 2, null],
      );
      near(
        eaten,
        dinner.portions[0]?.total.kcal ?? 0,
        1,
        "the plate as planned",
      );
      near(protein, dinner.portions[0]?.total.proteinG ?? 0, 1, "its protein");
      assert.ok(t.total_carbs_g !== null);
      assert.equal(
        await num("select count(*) from intake_meals"),
        0,
        "nothing was written down",
      );
      const b = await plan("yogurtBowl", d, "breakfast", WHO),
        l = await plan("stew", d, "lunch", WHO);
      t = await total("adult2", d);
      assert.deepEqual([t.label, t.assumed], ["complete", 3]);
      await record(b, [{ eater_id: E("adult2"), status: "skipped" }]);
      assert.equal(
        (await total("adult2", d)).assumed,
        2,
        "a record wins over the assumption",
      );
      assert.equal((await total("teen", d)).assumed, 3, "for that person only");
      await cancel(l);
      t = await total("adult2", d);
      assert.deepEqual(
        [t.label, t.assumed, t.estimated],
        ["estimate", 1, 1],
        "everyone ate out: a normal meal for each",
      );
      await db.exec(
        "delete from intake_meals; delete from planned_meals where slot <> 'dinner'",
      );
      await eat(dinner);
      t = await total("adult1", d);
      assert.deepEqual(
        [t.label, t.known, t.unknown, t.assumed],
        ["at_least", 1, 2, 0],
      );
      near(Number(t.kcal), eaten, 0.5, "confirming changes no number");
      await record(
        null,
        [{ eater_id: E("adult1"), status: "skipped" }],
        d,
        "breakfast",
      );
      await record(
        null,
        [{ eater_id: E("adult1"), status: "unknown" }],
        d,
        "lunch",
      );
      t = await total("adult1", d);
      assert.deepEqual([t.label, t.known, t.unknown], ["at_least", 2, 1]);
      near(Number(t.kcal), eaten, 0.5, "unknown adds nothing");
      for (const items of [
        [],
        [
          {
            name: "Something with noodles",
            source: "description",
            kcal: null,
            protein_g: null,
          },
        ],
      ]) {
        await record(
          null,
          [{ eater_id: E("adult1"), status: "elsewhere", items }],
          d,
          "lunch",
        );
        t = await total("adult1", d);
        assert.deepEqual(
          [t.label, t.unknown, t.estimated],
          ["estimate", 0, 1],
          "elsewhere without a number",
        );
        near(Number(t.kcal), eaten + normal.kcal, 0.5, "a normal lunch");
        near(
          Number(t.protein_high),
          protein + normal.proteinHigh,
          0.5,
          "with its range",
        );
      }
      const guest = (
        await as("adult1", (tx) =>
          one<{ id: string }>(
            tx,
            "insert into eaters (name) values ('Guest') returning id",
          ),
        )
      ).id;
      eid.set("guest", guest);
      await record(
        null,
        [{ eater_id: guest, status: "elsewhere" }],
        d,
        "lunch",
      );
      assert.deepEqual(
        [
          (await total("guest" as Who, d)).label,
          (await total("guest" as Who, d)).kcal,
        ],
        ["unknown", null],
        "no target yet, so no normal meal",
      );
      await db.query("delete from eaters where id = $1", [guest]);
      const burrito = guess("Burrito", 900, 35, { source: "description" });
      await record(
        null,
        [{ eater_id: E("adult1"), status: "elsewhere", items: [burrito] }],
        d,
        "lunch",
      );
      t = await total("adult1", d);
      assert.deepEqual(
        [t.label, t.unknown, t.total_carbs_g],
        ["estimate", 0, null],
      );
      for (const [got, want] of [
        [t.kcal, eaten + 900],
        [t.kcal_low, eaten + 720],
        [t.protein_low, protein + 21],
        [t.protein_g, protein + 35],
        [t.protein_high, protein + 49],
      ] as const)
        near(Number(got), want, 0.5, "range");
      await record(
        null,
        [
          {
            eater_id: E("adult1"),
            status: "elsewhere",
            items: [{ ...burrito, missing_count: 1 }],
          },
        ],
        d,
        "lunch",
      );
      t = await total("adult1", d);
      assert.deepEqual(
        [t.label, t.missing_count],
        ["at_least", 1],
        "one food of the description is in no table",
      );
      await record(
        null,
        [
          {
            eater_id: E("adult1"),
            status: "elsewhere",
            items: [
              {
                name: "Menu",
                source: "typed",
                kcal: 600,
                protein_g: 30,
                carbs_g: 50,
                fat_g: 20,
              },
            ],
          },
        ],
        d,
        "lunch",
      );
      t = await total("adult1", d);
      assert.equal(t.label, "estimate");
      near(Number(t.kcal_low), eaten + 600, 0.5, "typed numbers have no range");
      assert.ok(t.total_carbs_g !== null);
      await record(
        null,
        [{ eater_id: E("adult1"), status: "skipped" }],
        d,
        "lunch",
      );
      t = await total("adult1", d);
      assert.deepEqual([t.label, t.known], ["complete", 3]);
      near(Number(t.kcal), eaten, 0.5, "a skipped lunch is a real zero");
      assert.ok(t.total_carbs_g !== null);
      for (const bad of [
        { ...burrito, kcal_high: 800 },
        { ...burrito, protein_low: null },
      ])
        await assert.rejects(
          record(
            null,
            [{ eater_id: E("adult1"), status: "elsewhere", items: [bad] }],
            d,
            "lunch",
          ),
          code("23514"),
        );
      const now = await plan("pasta", today, "breakfast", ["adult1"]);
      t = await total("adult1", today);
      assert.deepEqual(
        [t.label, t.assumed, t.kcal],
        ["planned", 0, null],
        "today is not over",
      );
      assert.ok(Number(t.planned_kcal) > 100);
      await eat(now);
      t = await total("adult1", today);
      assert.deepEqual(
        [t.label, t.still_open, t.missing_count],
        ["so_far", 2, 1],
        "basil has no nutrition: at least",
      );
      const trip = await plan("stew", today, "dinner", ["adult1"], {
        away: [
          {
            eater_id: E("teen"),
            status: "away",
            estimate: guess("Canteen", 700, 30),
          },
          { eater_id: E("adult2"), status: "away" },
        ],
      });
      await eat(trip);
      assert.equal(
        Number((await total("teen", today)).kcal),
        700,
        "away with a guess is confirmed with it",
      );
      assert.equal(
        (await total("adult2", today)).kcal,
        null,
        "away without one: nothing is written, it counts once the day is over",
      );
      await undo(trip);
      assert.equal(
        (await total("teen", today)).kcal,
        null,
        "undo also takes back the guess it filled in",
      );
      await record(trip, [
        {
          eater_id: E("teen"),
          status: "elsewhere",
          items: [guess("Canteen", 700, 30)],
        },
      ]);
      await undo(trip);
      assert.equal(
        Number((await total("teen", today)).kcal),
        700,
        "but not the same guess when it was entered by hand",
      );
      await save({
        id: randomUUID(),
        date: day(-3),
        slot: "dinner",
        recipe_id: null,
        title: "Pizza night",
        eaters: [{ eater_id: E("teen") }],
      });
      t = await total("teen", day(-3));
      assert.deepEqual(
        [t.assumed, t.estimated, Number(t.kcal)],
        [1, 1, guessMeal("normal", DAY.teen.day, "dinner", "x").kcal],
        "a meal without a recipe counts as a normal one",
      );
    });
    test("a normal meal: SQL and TypeScript agree for every target; a typed meal never counts less than what is known about it", async () => {
      await clean();
      const old = await db.query<{ n: number }>(
          "select count(*)::int n from eater_targets",
        ),
        other = (
          await as("adult1", (tx) =>
            one<{ id: string }>(
              tx,
              "insert into eaters (name) values ('Guest') returning id",
            ),
          )
        ).id;
      await as("adult1", (tx) =>
        tx.query(
          "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, protein_g) values ($1,'2026-01-01',1000,1500,50)",
          [other],
        ),
      );
      for (let kcal = 1203; kcal < 4000; kcal += 37) {
        await db.query(
          "update eater_targets set kcal_target = $2, kcal_min = 1000 where eater_id = $1",
          [other, kcal],
        );
        for (const slot of ["breakfast", "lunch", "dinner"] as const) {
          const g = guessMeal(
            "normal",
            { kcalMin: 1000, kcalTarget: kcal, kcalMax: null, proteinG: 50 },
            slot,
            "x",
          );
          assert.deepEqual(
            (
              await one<{ j: Row }>(
                db,
                "select private.normal_meal($1,$2,$3) j",
                [other, today, slot],
              )
            ).j,
            {
              kcal_low: g.kcalLow,
              kcal: g.kcal,
              kcal_high: g.kcalHigh,
              protein_low: g.proteinLow,
              protein_g: g.proteinG,
              protein_high: g.proteinHigh,
            },
            `${kcal} ${slot}`,
          );
        }
      }
      await as("adult1", (tx) =>
        tx.query(
          "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, protein_g) values ($1,$2,1000,2000,50)",
          [other, today],
        ),
      );
      assert.notEqual(
        await num("select private.normal_meal($1,$2,'dinner')->>'kcal'", [
          other,
          day(-1),
        ]),
        800,
        "yesterday keeps yesterday's target",
      );
      assert.equal(
        await num("select private.normal_meal($1,$2,'dinner')->>'kcal'", [
          other,
          today,
        ]),
        800,
      );
      await db.query("delete from eaters where id = $1", [other]);
      assert.equal(
        (
          await db.query<{ n: number }>(
            "select count(*)::int n from eater_targets",
          )
        ).rows[0]?.n,
        old.rows[0]?.n,
      );
      const normal = guessMeal("normal", DAY.teen.day, "lunch", "Lunch"),
        found = (kcal: number) => ({
          low: { kcal: kcal * 0.8, proteinG: 5 },
          mid: { kcal, proteinG: 8 },
          high: { kcal: kcal * 1.2, proteinG: 12 },
        }),
        from = (
          kcal: number | null,
          missing: string[],
          n: MealGuess | null = normal,
        ) =>
          guessFromDescription(
            { range: kcal === null ? null : found(kcal), missing },
            "Typed words",
            n,
          );
      assert.equal(from(90, [])?.kcal, 90, "an apple is an apple");
      assert.deepEqual(
        from(90, ["kebab"]),
        { ...normal, name: "Typed words" },
        "an apple and something unknown: at least a normal meal",
      );
      assert.deepEqual(
        [from(1500, ["kebab"])?.kcal, from(1500, ["kebab"])?.missingCount],
        [1500, 1],
        "already more than a normal meal",
      );
      assert.deepEqual(
        from(null, ["kebab"]),
        { ...normal, name: "Typed words" },
        "nothing found",
      );
      assert.equal(from(null, ["kebab"], null), null, "and no target");
      assert.equal(from(90, ["kebab"], null)?.kcal, 90);
    });
    test("usual meals: a standing guess counts as a guess once the day is over, without a tap; any day can differ; changing it leaves past days alone", async () => {
      await clean();
      type Slots = {
        slot: Slot;
        state: string;
        title: string | null;
        kcal: string | null;
        is_estimate: boolean;
        planned_kcal: string | null;
        planned_protein_g: string | null;
        protein_g: string | null;
      };
      const slots = (w: Who, d: string): Promise<Slots[]> =>
          as(
            "adult1",
            async (tx) =>
              (
                await tx.query<Slots>("select * from day_slots($1,$1,$2)", [
                  d,
                  E(w),
                ])
              ).rows,
          ),
        lunch = async (d: string): Promise<Slots> => {
          const x = (await slots("teen", d))[1];
          assert.ok(x);
          return x;
        };
      const every = (g: Row | null): string =>
          JSON.stringify(
            [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
              weekday,
              slot: "lunch",
              estimate: g,
            })),
          ),
        back = (n: number): Promise<unknown> =>
          db.query(
            "update usual_meals set effective_from = effective_from - $1::int",
            [n],
          );
      await call("set_usual_meals($1,$2)", [
        E("teen"),
        every(guess("Canteen", 800, 30)),
      ]);
      assert.deepEqual(
        (await slots("teen", day(-1))).map((x) => x.state),
        ["none", "none", "none"],
        "nothing is claimed for days before it was set",
      );
      let x = await lunch(today);
      assert.deepEqual(
        [x.state, x.title, x.kcal, Number(x.planned_kcal)],
        ["away", "Canteen", null, 800],
        "today it is still to come",
      );
      assert.deepEqual(
        [
          (await total("teen", today)).label,
          Number((await total("teen", today)).planned_kcal),
        ],
        ["planned", 800],
      );
      await back(10);
      x = await lunch(day(-1));
      assert.deepEqual(
        [x.state, Number(x.kcal), x.is_estimate],
        ["away", 800, true],
      );
      const t = await total("teen", day(-1));
      assert.deepEqual(
        [t.label, t.known, t.unknown, Number(t.kcal_low)],
        ["at_least", 1, 2, 640],
      );
      await call("set_usual_meals($1,$2)", [
        E("teen"),
        every(guess("Bigger lunch", 1000, 40)),
      ]);
      assert.deepEqual(
        [
          Number((await lunch(day(-1))).kcal),
          Number((await lunch(day(1))).planned_kcal),
        ],
        [800, 1000],
        "past days keep theirs",
      );
      await call("set_usual_meals($1,'[]')", [E("teen")]);
      assert.deepEqual(
        [(await lunch(day(-1))).state, (await lunch(day(1))).state],
        ["away", "none"],
        "eats with us again from today on",
      );
      await record(
        null,
        [{ eater_id: E("teen"), status: "skipped" }],
        day(-1),
        "lunch",
      );
      assert.deepEqual(
        [(await lunch(day(-1))).state, Number((await lunch(day(-1))).kcal)],
        ["skipped", 0],
        "a record wins",
      );
      await plan("stew", day(-2), "lunch", ["teen"]);
      assert.deepEqual(
        [
          (await lunch(day(-2))).state,
          (await lunch(day(-2))).title === "Canteen",
        ],
        ["assumed", false],
        "planned at home that day: the usual guess does not apply",
      );
      await plan("stew", day(-3), "lunch", ["adult1"], {
        away: [{ eater_id: E("teen"), status: "away" }],
      });
      x = await lunch(day(-3));
      assert.deepEqual(
        [x.state, Number(x.kcal), x.is_estimate],
        ["away", guessMeal("normal", DAY.teen.day, "lunch", "x").kcal, true],
        "away without a guess that day: a normal meal",
      );
      const row = (s: Slots): Parameters<typeof otherMeals>[0][number] => ({
        slot: s.slot,
        state: s.state,
        kcal: s.kcal === null ? null : Number(s.kcal),
        proteinG: s.protein_g === null ? null : Number(s.protein_g),
        plannedKcal: s.planned_kcal === null ? null : Number(s.planned_kcal),
        plannedProteinG:
          s.planned_protein_g === null ? null : Number(s.planned_protein_g),
      });
      await call("set_usual_meals($1,$2)", [
        E("teen"),
        every(guess("Canteen", 800, 30)),
      ]);
      assert.deepEqual(
        otherMeals((await slots("teen", day(1))).map(row), "dinner"),
        [{ slot: "lunch", macros: { kcal: 800, proteinG: 30 } }],
        "dinner is sized around it; the open breakfast keeps its share",
      );
      for (const bad of [
        [{ weekday: 8, slot: "lunch", estimate: null }],
        [{ weekday: 1, slot: "lunch", estimate: { kcal: 800 } }],
      ])
        await assert.rejects(
          call("set_usual_meals($1,$2)", [E("teen"), JSON.stringify(bad)]),
          code("23514"),
        );
      const day2 = {
          kcalMin: 2200,
          kcalTarget: 2500,
          kcalMax: null,
          proteinG: 55,
        },
        small = guessMeal("small", day2, "lunch", "Canteen"),
        big = guessMeal("big", day2, "lunch", "Canteen");
      assert.deepEqual(guessMeal("normal", day2, "lunch", "Canteen"), {
        name: "Canteen",
        source: "size",
        kcalLow: 660,
        kcal: 880,
        kcalHigh: 1090,
        proteinLow: 16,
        proteinG: 33,
        proteinHigh: 55,
        missingCount: 0,
      });
      assert.deepEqual([small.kcal, big.kcal], [610, 1310]);
      for (const g of [small, big])
        await call("set_usual_meals($1,$2)", [
          E("teen"),
          every(guessJson(g) as Row),
        ]);
    });
    test("carbs are shown as on a US label, fiber included; a food that states no fiber is marked; SQL and TypeScript agree", async () => {
      await clean();
      const skyr = randomUUID(),
        bowl = randomUUID(),
        bread = product("bread");
      for (const [c, f] of [
        [41, 6],
        [4.1, null],
        [0, 0],
      ] as const)
        assert.equal(
          await num("select private.total_carbs($1,$2)", [c, f]),
          totalCarbs(c, f),
        );
      const bean = await one<{ c: string; f: string; partial: boolean }>(
          db,
          "select total_carbs_g c, fiber_g f, fiber_partial partial from recipe_nutrition where recipe_id = $1",
          [R("stew")],
        ),
        raw = await num(
          "select sum(carbs_g) / $2::numeric from component_nutrition where recipe_id = $1",
          [R("stew"), RECIPES.stew.servings],
        );
      assert.ok(Number(bean.f) > 3);
      assert.equal(bean.partial, false);
      near(Number(bean.c), raw + Number(bean.f), 0.01, "carbs plus fiber");
      await call("save_product($1)", [
        JSON.stringify({
          id: skyr,
          name: "Skyr, EU label",
          nutrition_source: "label",
          per_100g: {
            kcal: 64,
            protein_g: 11,
            carbs_g: 4.1,
            fat_g: 0.2,
            fiber_g: null,
          },
        }),
      ]);
      await call("save_recipe($1)", [
        JSON.stringify({
          id: bowl,
          title: "Bowl",
          servings: 1,
          slots: ["breakfast"],
          tags: [],
          steps: [{ title: null, text: "Mix.", minutes: null }],
          components: [
            {
              id: null,
              name: "Bowl",
              role: "mixed",
              ingredients: [
                { product_id: skyr, grams: 200, unit: "g" },
                { product_id: P("oats"), grams: 50, unit: "g" },
              ],
            },
          ],
        }),
      ]);
      const b = await one<{ c: string; partial: boolean }>(
        db,
        "select total_carbs_g c, fiber_partial partial from recipe_nutrition where recipe_id = $1",
        [bowl],
      );
      near(Number(b.c), 8.2 + 29 + 5, 0.01, "what is known");
      assert.equal(b.partial, true, "fiber not stated");
      const m = await plan("stew", today, "dinner", WHO, {
        boosters: [
          { eater_id: E("adult1"), product_id: P("bread"), grams: 80 },
        ],
      });
      await eat(m);
      const plate = m.portions[0];
      assert.ok(plate);
      const fiber = await num(
        "select sum(o.grams * c.fiber_g / 100) from portions o join planned_components c on c.id = o.planned_component_id where o.eater_id = $1 and o.planned_meal_id = $2",
        [E("adult1"), m.id],
      );
      assert.ok(fiber > 3);
      let t = await total("adult1", today);
      near(
        Number(t.total_carbs_g),
        plate.total.carbsG +
          fiber +
          totalCarbs(bread.per100?.carbsG ?? 0, bread.fiberG ?? 0) * 0.8,
        0.5,
        "plate and bread",
      );
      assert.equal(t.fiber_partial, false);
      await record(m, [
        {
          eater_id: E("adult1"),
          status: "changed",
          items: [
            { product_id: P("bread"), grams: 100 },
            { product_id: skyr, grams: 100 },
          ],
        },
      ]);
      t = await total("adult1", today);
      near(Number(t.total_carbs_g), 47 + 4.1, 0.1, "products on their own");
      assert.equal(t.fiber_partial, true);
      await db.query("delete from recipes where id = $1", [bowl]);
      await clean();
      await db.query("delete from products where id = $1", [skyr]);
    });
    test("two phones: a tap counts only for the meal that was on the screen; otherwise nothing at all is written", async () => {
      const everything = async (): Promise<string> =>
        JSON.stringify(
          await Promise.all(
            [
              "planned_meals",
              "planned_meal_eaters",
              "planned_components",
              "portions",
              "planned_boosters",
              "intake_meals",
              "intake_items",
              "stock_items",
              "stock_uses",
              "shopping_items",
              "reactions",
            ].map(
              async (t) =>
                (await db.query(`select * from ${t} order by 1, 2`)).rows,
            ),
          ),
        );
      const start = async (): Promise<{ a: Meal; b: Meal; part: string }> => {
        await clean();
        await stock("chicken", { amount: 3000, unit: "g" });
        const a = await plan("chickenRice", today, "dinner", WHO),
          b = await plan("stew", day(1), "dinner", WHO);
        await call("create_shopping_list($1)", [days(today, day(1))]);
        return {
          a,
          b,
          part: (
            await one<{ id: string }>(
              db,
              "select id from planned_components where planned_meal_id = $1 and position = 0",
              [a.id],
            )
          ).id,
        };
      };
      const other = async (m: Meal): Promise<Row> =>
        (
          await mealJson("pasta", String(m.json.date), "dinner", WHO, {
            id: m.id,
          })
        ).json;
      type Tap = (m: Meal, part: string) => Promise<unknown>;
      const who = "adult1",
        j = JSON.stringify,
        rec = (m: Meal, e: Row): Promise<unknown> =>
          call("record_intake($1,$2,$3)", [m.id, j(m.json), j([e])], who);
      const taps: Record<string, Tap> = {
        confirm: (m) => call("confirm_meal($1,$2)", [m.id, j(m.json)], who),
        "as planned": (m) =>
          rec(m, { eater_id: E("teen"), status: "as_planned" }),
        changed: (m, part) =>
          rec(m, {
            eater_id: E("teen"),
            status: "changed",
            items: [{ planned_component_id: part, grams: 90 }],
          }),
        skipped: (m) => rec(m, { eater_id: E("teen"), status: "skipped" }),
        cancel: (m) => call("cancel_meal($1,$2)", [m.id, j(m.json)], who),
        "cancel for one": (m) =>
          call("cancel_for_eater($1,$2,$3)", [m.id, j(m.json), E("teen")], who),
        replace: async (m) =>
          call("replace_meal($1,$2)", [j(m.json), j(await other(m))], who),
        "move it": (m) =>
          call(
            "save_plan($1)",
            [j([{ ...m.json, date: day(4), expected: m.json }])],
            who,
          ),
      };
      const done: Record<string, string> = {
        confirm: "confirmed",
        "as planned": "recorded",
        changed: "recorded",
        skipped: "recorded",
        cancel: "cancelled",
        "cancel for one": "cancelled",
        replace: "replaced",
        "move it": "saved",
      };
      for (const [name, tap] of Object.entries(taps)) {
        let { a, b, part } = await start();
        const refused = async (
          what: string,
          want: string,
          m: Meal = a,
        ): Promise<void> => {
          const before = await everything();
          assert.equal(await tap(m, part), want, `${name}: ${what}`);
          assert.equal(
            await everything(),
            before,
            `${name}: ${what}, but something was written`,
          );
        };
        const stew = await mealJson("stew", today, "dinner", WHO, { id: a.id });
        assert.equal(
          await call(
            "replace_meal($1,$2)",
            [j(a.json), j(stew.json)],
            "adult2",
          ),
          "replaced",
        );
        await refused(
          "the other phone chose another dish",
          "changed_by_someone_else",
        );
        ({ a, b, part } = await start());
        assert.equal(
          await call(
            "save_plan($1)",
            [
              j([
                { ...a.json, date: day(1), expected: a.json },
                { ...b.json, date: today, expected: b.json },
              ]),
            ],
            "adult2",
          ),
          "saved",
        );
        await refused(
          "the two dinners traded places",
          "changed_by_someone_else",
        );
        ({ a, part } = await start());
        await cancel(a, "adult2");
        if (!name.startsWith("cancel") && name !== "skipped")
          await refused("the other phone cancelled it", "cancelled");
        if (name !== "move it")
          await refused("no such meal", "not_found", {
            ...a,
            id: randomUUID(),
            json: { ...a.json, id: randomUUID() },
          }); // saving a meal that is gone creates it: nothing to protect
        ({ a, part } = await start());
        const p = a.json.portions as Row[];
        await call(
          "save_plan($1)",
          [
            j([
              {
                ...a.json,
                portions: p.map((x) => ({
                  ...x,
                  grams: Number(x.grams) + 10,
                })),
              },
            ]),
          ],
          "adult2",
        );
        assert.equal(
          await tap(a, part),
          done[name],
          `${name}: new portion sizes of the same dish are fine`,
        );
        if (name === "changed")
          near(
            await num("select protein_g from intake_items"),
            await num(
              "select protein_g * 0.9 from planned_components where planned_meal_id = $1 and position = 0",
              [a.id],
            ),
            0.06,
            "the part was still found after the other phone saved",
          );
      }
      const { a, part } = await start(),
        changed = (items: Row[]): Promise<unknown> =>
          rec(a, { eater_id: E("teen"), status: "changed", items });
      let before = await everything();
      assert.equal(
        await changed([
          { planned_component_id: part, grams: 90 },
          { planned_component_id: randomUUID(), grams: 50 },
        ]),
        "changed_by_someone_else",
        "a part that is gone is never saved as a meal without numbers",
      );
      await assert.rejects(
        changed([{ product_id: randomUUID(), grams: 50 }]),
        code("P0002"),
      );
      assert.equal(await everything(), before);
      await call("cancel_for_eater($1,$2,$3)", [a.id, j(a.json), E("teen")]);
      before = await everything();
      assert.equal(
        await rec(a, { eater_id: E("teen"), status: "as_planned" }),
        "person_is_away",
      );
      assert.equal(await everything(), before);
      await cancel(a);
      const out = {
        ...a.json,
        eaters: WHO.map((w) => ({
          eater_id: E(w),
          status: "away",
          estimate: guess("Pub", 700, 30),
        })),
        components: [],
        portions: [],
      };
      assert.equal(
        await call("save_plan($1)", [j([out])]),
        "cancelled",
        "bringing a cancelled meal back must be meant",
      );
      await save({ ...out, expected: { ...a.json, status: "cancelled" } });
      const free = {
        id: randomUUID(),
        date: day(3),
        slot: "dinner",
        recipe_id: null,
        title: "Pizza night",
        eaters: [{ eater_id: E("teen") }],
      };
      await save(free);
      assert.equal(
        await call("confirm_meal($1,$2)", [
          free.id,
          j({ ...free, title: "Sushi night" }),
        ]),
        "changed_by_someone_else",
      );
      await eat({ id: free.id, json: free });
      await start();
      const c = await plan("stew", day(2), "dinner", WHO, {});
      for (const w of WHO)
        await call("cancel_for_eater($1,$2,$3,$4)", [
          c.id,
          j(c.json),
          E(w),
          j(guess("Pub", 700, 30)),
        ]);
      assert.equal(
        await call("confirm_meal($1,$2)", [c.id, j(c.json)]),
        "confirmed",
        "everyone ate out, with a guess each",
      );
      assert.equal(
        await call("confirm_meal($1,$2)", [c.id, j(c.json)], "adult2"),
        "already",
      );
      assert.equal(await undo(c), "cancelled");
    });
    test("recipes in grams by default; a member can switch their own household, to nothing else", async () => {
      const units = async (): Promise<unknown> =>
        (
          await db.query(
            "select recipe_units, count(*)::int as n from households group by 1 order by 1",
          )
        ).rows;
      const set = (to: string, who: Parameters<typeof as>[0]) =>
        as(who, (tx) =>
          tx.query("update households set recipe_units = $1", [to]),
        );
      const [first] = (await units()) as { recipe_units: string; n: number }[];
      assert.equal(first?.recipe_units, "metric");
      await set("us", "adult1");
      assert.deepEqual(await units(), [
        { recipe_units: "metric", n: (first?.n ?? 0) - 1 },
        { recipe_units: "us", n: 1 },
      ]);
      await assert.rejects(set("stones", "adult1"), /check constraint/);
      await set("metric", "adult2");
      assert.deepEqual(await units(), [first]);
    });
    test("dates: Los Angeles by default, a bad zone is refused, records never move, past records can be corrected", async () => {
      const zone = (z: string): Promise<unknown> =>
        as("adult1", (tx) =>
          tx.query("update households set timezone = $1", [z]),
        );
      assert.equal(
        (
          await one<{ timezone: string }>(
            db,
            "select timezone from households where id = $1",
            [H1],
          )
        ).timezone,
        "America/Los_Angeles",
      );
      const dates = async (): Promise<unknown> =>
          (
            await db.query(
              "select id, date::text from intake_meals order by id",
            )
          ).rows,
        before = await dates();
      await zone("Pacific/Kiritimati");
      assert.deepEqual(await dates(), before);
      const far = await as("adult1", (tx) =>
        one<{ a: string; b: string }>(
          tx,
          "select private.today()::text a, (now() at time zone 'Pacific/Kiritimati')::date::text b",
        ),
      );
      assert.equal(far.a, far.b);
      await assert.rejects(zone("Mars/Base"), code("22023"));
      await zone("America/Los_Angeles");
    });

    test("past meals take their ingredients by themselves: once, without a tap; corrections give them back; food counted later is left alone", async () => {
      await clean();
      await stock("chicken", { amount: 3000, unit: "g" });
      await stock("yogurt", { amount: 1000, unit: "g" });
      await counted("3 days");
      await call("create_shopping_list($1)", [days(today, day(3))]);
      const settle = (who: "adult1" | "adult2" = "adult1"): Promise<unknown> =>
          call("settle_past_meals()", [], who),
        night = async (id: string): Promise<unknown> =>
          db.query("update planned_meals set date = $2 where id = $1", [
            id,
            day(-1),
          ]);
      const m = await plan("chickenRice", day(1), "dinner", WHO, {
          boosters: [
            { eater_id: E("adult1"), product_id: P("yogurt"), grams: 200 },
          ],
        }),
        need = Number((await check("chicken"))?.need_g);
      await plan("chickenRice", day(2), "dinner", WHO);
      await stock("chicken", { amount: 2 * need, unit: "g" });
      await counted("3 days");
      assert.equal(viewOf(await line("chicken")), "not on the list");
      await night(m.id);
      assert.equal(await settle(), 1);
      assert.equal(
        await settle("adult2"),
        0,
        "the second phone finds nothing left to do",
      );
      near(await grams("chicken"), need, 1, "once");
      near(await grams("yogurt"), 800, 1, "the extra too");
      assert.notEqual(
        viewOf(await line("chicken")),
        "not on the list",
        "the open list follows: rough now, so have a look",
      );
      assert.equal(await num("select count(*) from intake_meals"), 0);
      m.json.date = day(-1);
      await record(m, [{ eater_id: E("adult1"), status: "elsewhere" }]);
      near(await grams("chicken"), need, 1, "the others still ate it");
      near(await grams("yogurt"), 1000, 1, "but not that extra");
      await record(m, [
        { eater_id: E("adult2"), status: "skipped" },
        { eater_id: E("teen"), status: "elsewhere" },
      ]);
      near(await grams("chicken"), 2 * need, 1, "nobody ate it");
      await record(m, [{ eater_id: E("teen"), status: "as_planned" }]);
      near(await grams("chicken"), need, 1, "one did after all");
      await undo(m);
      near(
        await grams("chicken"),
        need,
        1,
        "undo on a past day: that person counts as planned again",
      );
      await db.exec("delete from intake_meals");
      await db.exec("update planned_meals set is_settled = false");
      assert.equal(await settle(), 1);
      near(await grams("chicken"), need, 1, "again as planned");
      const beans = (
        await mealJson("stew", day(-1), "dinner", WHO, { id: m.id })
      ).json;
      await stock("beans", { location: "cupboard", amount: 2000, unit: "g" });
      await db.query(
        "update stock_items set counted_at = now() - interval '3 days' where product_id = $1",
        [P("beans")],
      );
      assert.equal(
        await call("replace_meal($1,$2)", [
          JSON.stringify(m.json),
          JSON.stringify(beans),
        ]),
        "replaced",
      );
      near(
        await grams("chicken"),
        2 * need,
        1,
        "yesterday it was the stew: chicken back",
      );
      assert.ok((await grams("beans")) < 2000, "beans gone");
      await cancel({ id: m.id, json: beans });
      assert.equal(await grams("beans"), 2000, "no, they ate out");
      // counted after the meal: the count already knows
      for (const how of ["settled", "recorded"] as const) {
        await clean();
        const y = await plan("chickenRice", day(-1), "dinner", WHO);
        await db.query("update planned_meals set is_settled = false");
        await stock("chicken", { amount: 900, unit: "g" });
        if (how === "settled") await settle();
        else await eat(y);
        assert.equal(await grams("chicken"), 900, how);
        await record(
          y,
          WHO.map((w) => ({ eater_id: E(w), status: "skipped" })),
        );
        assert.equal(
          await grams("chicken"),
          900,
          "and a correction adds nothing",
        );
      }
      for (const how of [
        "undo",
        "correction",
        "next day",
        "a look without counting",
      ] as const) {
        await clean();
        await stock("chicken", { amount: 3000, unit: "g" });
        await counted("3 days");
        const x = await plan("chickenRice", today, "dinner", WHO);
        await eat(x);
        near(await grams("chicken"), 3000 - need, 1, "eaten");
        await later();
        await stock(
          "chicken",
          how === "a look without counting" ? {} : { amount: 1700, unit: "g" },
        );
        await later();
        if (how === "correction")
          await record(x, [{ eater_id: E("teen"), status: "as_planned" }]);
        else if (how === "next day") {
          await db.query("update intake_meals set date = $1", [day(-1)]);
          await night(x.id);
          await db.exec(
            "update intake_meals set created_at = created_at - interval '1 day'; update stock_items set counted_at = counted_at - interval '1 day'; update stock_uses set used_at = used_at - interval '1 day'",
          );
          assert.equal(await settle(), 1);
        } else await undo(x);
        near(
          await grams("chicken"),
          how === "a look without counting" ? 3000 : 1700,
          1,
          `counted after dinner, then ${how}`,
        );
      }
      // it is in the pot already
      await clean();
      await stock("chicken", { amount: 3000, unit: "g" });
      await counted("3 days");
      const big = await plan("chickenRice", day(-1), "dinner", WHO, {
          extra: 2,
        }),
        rest = await plan("chickenRice", today, "lunch", ["adult1", "teen"], {
          leftoverOf: big.id,
        }),
        left = await grams("chicken"),
        pot = await num(
          "select sum(cooked_g) from planned_components where planned_meal_id = $1",
          [big.id],
        );
      assert.equal(
        await call("replace_meal($1,$2)", [
          JSON.stringify(rest.json),
          JSON.stringify(
            (
              await mealJson("stew", today, "lunch", ["adult1"], {
                id: rest.id,
              })
            ).json,
          ),
        ]),
        "replaced",
      );
      assert.equal(
        await num(
          "select sum(cooked_g) from planned_components where planned_meal_id = $1",
          [big.id],
        ),
        pot,
        "yesterday's dinner does not shrink",
      );
      assert.equal(await grams("chicken"), left);
      await clean();
      await stock("rice", { location: "cupboard" });
      await counted("3 days");
      await plan("chickenRice", day(-1), "dinner", WHO);
      assert.ok(
        (await num("select low_g from stock_amounts")) < 453,
        "food that nobody counted: the lower bound moves",
      );
      assert.ok((await grams("rice")) < 907, "and so does the guess");
    });
    test("have / check / missing: rough amounts, staples, food set aside for earlier meals, past meals that used some", async () => {
      await clean();
      await plan("chickenRice", day(3), "dinner", WHO);
      const need = Number((await check("chicken"))?.need_g),
        state = async (
          k: ProductKey,
          on = days(today, day(6)),
        ): Promise<string> => (await check(k, on))?.state ?? "not needed";
      assert.equal(await state("chicken"), "missing", "never recorded");
      for (const [what, s, want] of [
        ["enough, weighed", { amount: need, unit: "g" }, "have"],
        ["4 % short", { amount: need * 0.96, unit: "g" }, "have"],
        ["half of it", { amount: need / 2, unit: "g" }, "missing"],
        [
          "roughly enough",
          { amount: need * 1.1, unit: "g", is_rough: true },
          "check",
        ],
        [
          "roughly twice",
          { amount: need * 2, unit: "g", is_rough: true },
          "have",
        ],
        [
          "some of a pack bigger than the need by far",
          { pack_g: need * 2.2 },
          "have",
        ],
        [
          "some, but dinner needs nearly a whole pack",
          { pack_g: need * 1.1 },
          "check",
        ],
        [
          "seen on a full shelf only",
          { pack_g: need * 3, needs_check: true },
          "check",
        ],
        [
          "two packs",
          { amount: 2, unit: "pack" },
          need <= 1360 ? "have" : "missing",
        ],
        [
          "a big pack about half full",
          { level: "half", pack_g: need * 2 },
          "check",
        ],
        ["a full big pack", { level: "full", pack_g: need * 2 }, "have"],
        ["used up", { amount: 0, unit: "g" }, "missing"],
      ] as const) {
        await db.exec("delete from stock_items");
        await stock("chicken", s);
        assert.equal(await state("chicken"), want, what);
      }
      await stock("chicken", { amount: need / 2, unit: "g" });
      near(
        Number((await check("chicken"))?.short_g),
        need / 2,
        1,
        "only the rest is bought",
      );
      await stock("chicken", { amount: need * 2, unit: "g" });
      await counted("8 days");
      assert.equal(await state("chicken"), "check", "not seen for 8 days");
      await stock("chicken", { location: "freezer", amount: need, unit: "g" });
      assert.equal(await state("chicken"), "have", "the freezer row is fresh");
      await clean();
      await plan("chickenRice", day(3), "dinner", WHO);
      await stock("chicken", { amount: need, unit: "g" });
      await plan("chickenRice", day(1), "dinner", WHO);
      assert.equal(
        await state("chicken", days(day(2), day(6))),
        "missing",
        "tomorrow's dinner uses it first",
      );
      near(
        Number((await check("chicken", days(day(2), day(6))))?.reserved_g),
        need,
        1,
        "set aside",
      );
      await plan("chickenRice", day(5), "dinner", WHO);
      const gap = await check("chicken", [day(1), day(5)]);
      near(Number(gap?.need_g), 2 * need, 1, "only the chosen days");
      near(
        Number(gap?.reserved_g),
        need,
        1,
        "a day left out in the middle still uses its food",
      );
      near(
        Number((await check("chicken", [day(1), day(3)]))?.reserved_g),
        0,
        0,
        "days after the last chosen one do not",
      );
      await clean();
      await plan("chickenRice", day(3), "dinner", WHO);
      await stock("chicken", { amount: need * 2.5, unit: "g" });
      await counted("3 days");
      assert.equal(await state("chicken"), "have");
      const y = await plan("chickenRice", day(-1), "dinner", WHO);
      await db.query("update planned_meals set is_settled = false");
      assert.equal(
        await state("chicken"),
        "have",
        "yesterday's dinner took its share",
      );
      near(
        await grams("chicken"),
        1.5 * need,
        1,
        "without anyone confirming it",
      );
      await record(
        y,
        WHO.map((w) => ({ eater_id: E(w), status: "elsewhere" })),
      );
      near(
        await grams("chicken"),
        2.5 * need,
        1,
        "everyone ate elsewhere: nothing was used",
      );
      await clean();
      const staple = (on: boolean): Promise<unknown> =>
        as("adult1", (tx) =>
          tx.query("update products set is_staple = $1 where id = $2", [
            on,
            P("milk"),
          ]),
        );
      assert.equal(await state("milk"), "not needed");
      await staple(true);
      assert.equal(await state("milk"), "check", "a staple nobody recorded");
      for (const [s, want] of [
        [{ level: "full" }, "have"],
        [{ level: "half" }, "have"],
        [{ level: "low" }, "missing"],
        [{ amount: 0, unit: "g" }, "missing"],
      ] as const) {
        await stock("milk", s);
        assert.equal(await state("milk"), want, JSON.stringify(s));
      }
      await staple(false);
    });
    test("a scan says what is there: no amount is needed, what was known stays, two photos of one pack are not two packs", async () => {
      await clean();
      await stock("rice", { location: "cupboard", amount: 500, unit: "g" });
      await stock("beans", { location: "cupboard", amount: 0, unit: "g" });
      await call("set_stock($1)", [
        JSON.stringify([
          {
            product_id: P("egg"),
            location: "fridge",
            amount: 6,
            unit: "piece",
          },
          { product_id: P("milk"), location: "fridge", level: "half" },
          {
            product_id: P("egg"),
            location: "fridge",
            amount: 4,
            unit: "piece",
          },
          { product_id: P("egg"), location: "fridge" },
        ]),
      ]);
      assert.equal(await grams("egg"), 300, "the higher count, not the sum");
      assert.equal(await grams("rice"), 500, "not in the photo is not gone");
      await stock("egg", { amount: 3, unit: "piece" });
      assert.equal(await grams("egg"), 150, "a new count replaces the old one");
      await db.exec(
        "update stock_items set last_seen_at = now() - interval '9 days'",
      );
      await stock("egg");
      const e = await one<{ amount: string; fresh: boolean }>(
        db,
        "select amount, last_seen_at > now() - interval '1 minute' fresh from stock_items where product_id = $1",
        [P("egg")],
      );
      assert.deepEqual(
        [Number(e.amount), e.fresh],
        [3, true],
        "seen again without a count: the known amount stays",
      );
      await stock("beans", { location: "cupboard" });
      assert.deepEqual(
        (
          await db.query(
            "select amount, level from stock_items where product_id = $1",
            [P("beans")],
          )
        ).rows,
        [{ amount: "425.00", level: null }],
        "was used up, is there again: one can",
      );
      await stock("oats", { location: "cupboard", needs_check: true });
      assert.equal(
        await num("select count(*) from stock_items where needs_check"),
        1,
      );
      // Both would else happen in the same millisecond, and "seen again" is only what is later.
      await db.exec(
        "update stock_items set last_seen_at = now() - interval '1 minute'",
      );
      await stock("oats", { location: "cupboard" });
      assert.equal(
        await num("select count(*) from stock_items where needs_check"),
        0,
      );
      await assert.rejects(
        stock("egg", { amount: 3, unit: "piece", level: "half" }),
        code("23514"),
      );
    });
    test("'have it, check': either answer settles it, also for levels, unknown amounts and pinches; repeating it does nothing", async () => {
      for (const enough of [true, false])
        for (const s of [
          { level: "half" },
          {},
          { amount: 700, unit: "g", is_rough: true },
          { needs_check: true, pack_g: 5000 },
          null,
        ]) {
          await clean();
          await plan("chickenRice", day(1), "dinner", WHO);
          if (s) await stock("chicken", s);
          else
            await as("adult1", (tx) =>
              tx.query("update products set is_staple = true where id = $1", [
                P("chicken"),
              ]),
            );
          if ((await check("chicken"))?.state !== "check") {
            assert.ok(
              s && "level" in s,
              "only the half pack may already be too little",
            );
            continue;
          }
          await call("create_shopping_list($1)", [days(today, day(3))]);
          const l = await line("chicken");
          assert.equal(viewOf(l), "check");
          for (const who of ["adult1", "adult2"] as const)
            await call("answer_check($1,$2)", [l?.id, enough], who);
          assert.equal(
            (await check("chicken"))?.state,
            enough ? "have" : "missing",
            JSON.stringify([enough, s]),
          );
          assert.equal(
            viewOf(await line("chicken")),
            enough ? "not on the list" : "open",
          );
        }
      await clean();
      await plan("chickenRice", day(1), "dinner", WHO);
      await as("adult1", (tx) =>
        tx.query("update products set is_staple = true where id = $1", [
          P("milk"),
        ]),
      );
      await stock("milk", { level: "low" });
      await call("create_shopping_list($1)", [days(today, day(3))]);
      for (const k of ["chicken", "milk"] as const) {
        const l = await line(k);
        assert.equal(viewOf(l), "open");
        for (const who of ["adult1", "adult2"] as const)
          await call("answer_check($1,true)", [l?.id], who);
        assert.equal((await check(k))?.state, "have", `I already have ${k}`);
        assert.equal(viewOf(await line(k)), "not on the list");
      }
      await clean();
      const salt = randomUUID();
      await call("save_product($1)", [
        JSON.stringify({
          id: salt,
          name: "Salt",
          nutrition_source: "negligible",
          per_100g: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
        }),
      ]);
      const pinch = randomUUID();
      await call("save_recipe($1)", [
        JSON.stringify({
          id: pinch,
          title: "Salted soup",
          servings: 3,
          slots: ["dinner"],
          tags: [],
          steps: [{ title: null, text: "Cook.", minutes: null }],
          components: [
            {
              id: null,
              name: "Soup",
              role: "mixed",
              ingredients: [
                { product_id: P("carrot"), grams: 600, unit: "g" },
                { product_id: salt, grams: null, unit: "to_taste" },
              ],
            },
          ],
        }),
      ]);
      const part = await one<{ id: string }>(
        db,
        "select id from recipe_components where recipe_id = $1",
        [pinch],
      );
      for (const enough of [true, false]) {
        await clean();
        await save({
          id: randomUUID(),
          date: day(1),
          slot: "dinner",
          recipe_id: pinch,
          title: "Salted soup",
          eaters: [{ eater_id: E("teen") }],
          components: [
            {
              recipe_component_id: part.id,
              position: 0,
              name: "Soup",
              role: "mixed",
              batch_factor: 1,
              cooked_g: 540,
              kcal: 40,
              protein_g: 1,
              carbs_g: 7,
              fat_g: 0,
            },
          ],
          portions: [{ position: 0, eater_id: E("teen"), grams: 540 }],
        });
        await call("create_shopping_list($1)", [days(today, day(3))]);
        const l = await line(salt);
        assert.equal(viewOf(l), "check", "a pinch of salt nobody recorded");
        await call("answer_check($1,$2)", [l?.id, enough]);
        assert.equal((await check(salt))?.state, enough ? "have" : "missing");
      }
    });
    test("shopping: whole packs, family pack with half to the freezer, usual store learned, twice is once, untick takes it back", async () => {
      await clean();
      await plan("chickenRice", day(1), "dinner", WHO);
      await call("create_shopping_list($1)", [days(today, day(2))]);
      let l = await line("chicken");
      const need = Number(l?.need_g);
      assert.equal(l?.is_suggested_store, true, "no usual store yet");
      const tick = (who: "adult1" | "adult2" = "adult1"): Promise<unknown> =>
        call(
          "check_item($1, true, null, $2, 1360, 2720)",
          [l?.id, sid.get("Costco")],
          who,
        );
      await tick();
      await tick("adult2");
      assert.equal(await grams("chicken"), 2720, "one family pack");
      assert.equal(
        await num(
          "select est_g from stock_amounts where product_id = $1 and location = 'freezer'",
          [P("chicken")],
        ),
        1360,
      );
      l = await line("chicken");
      assert.deepEqual(
        [viewOf(l), l?.store_name, l?.is_suggested_store, Number(l?.pack_g)],
        ["done", "Costco", false, 2720],
      );
      await plan("chickenRice", day(2), "dinner", WHO);
      assert.equal(
        viewOf(await line("chicken")),
        "done",
        "the surplus covers the next dinner",
      );
      assert.equal((await check("chicken"))?.state, "have");
      assert.ok(2 * need < 2720);
      await call("check_item($1, false)", [l?.id]);
      await call("check_item($1, false)", [l?.id]);
      assert.equal(await grams("chicken"), 0);
      await call("sync_shopping_list()");
      l = await line("chicken");
      assert.equal(viewOf(l), "open");
      near(Number(l?.need_g), 2 * need, 10, "both dinners");
      await call("check_item($1, true, null, $2)", [l?.id, sid.get("Safeway")]);
      assert.equal(
        await grams("chicken"),
        buyAmount(Number(l?.need_g), 680),
        "Safeway packs",
      );
      assert.equal(
        await num("select count(*) from product_stores where product_id = $1", [
          P("chicken"),
        ]),
        2,
      );
    });
    test("shops: every line has one, suggested if need be; one move is remembered, also for hand-written things", async () => {
      await clean();
      const all = async (): Promise<
          (Line & { label: string; aisle: string })[]
        > =>
          as(
            "adult1",
            async (tx) =>
              (
                await tx.query<Line & { label: string; aisle: string }>(
                  "select s.* from shopping_lines s join shopping_lists l on l.id = s.list_id where l.closed_at is null",
                )
              ).rows,
          ),
        shop = async (
          k: string,
        ): Promise<[string | null | undefined, boolean | undefined]> => {
          const l = await line(k);
          return [l?.store_name, l?.is_suggested_store];
        },
        nextList = async (): Promise<void> => {
          await call("close_shopping_list($1)", [
            (
              await one<{ id: string }>(
                db,
                "select id from shopping_lists where closed_at is null",
              )
            ).id,
          ]);
          await call("create_shopping_list($1)", [days(today, day(3))]);
        };
      await plan("pasta", day(1), "dinner", WHO);
      await plan("chickenRice", day(2), "dinner", WHO);
      await call("create_shopping_list($1)", [days(today, day(3))]);
      const first = (
        await one<{ name: string }>(
          db,
          "select name from stores where household_id = $1 order by position limit 1",
          [H1],
        )
      ).name;
      let l = await all();
      assert.ok(l.length > 5);
      assert.ok(
        l.every((x) => x.store_name === first && x.is_suggested_store),
        "nothing is known yet: the first shop",
      );
      const costco = sid.get("Costco"),
        tj = [...sid].find(([n]) => n !== "Costco" && n !== first),
        rice = await line("rice");
      assert.ok(tj);
      await call("move_item($1,$2)", [rice?.id, costco]);
      assert.deepEqual(await shop("rice"), ["Costco", false]);
      assert.deepEqual(
        await shop("pasta"),
        [first, true],
        "a line that nobody touched stays where it is",
      );
      await nextList();
      assert.deepEqual(await shop("rice"), ["Costco", false]);
      assert.deepEqual(
        await shop("pasta"),
        ["Costco", true],
        "same aisle as the rice",
      );
      assert.deepEqual(
        await shop("chicken"),
        ["Costco", true],
        "nothing known about meat: the longest list",
      );
      await call(
        "move_item($1,$2)",
        [(await line("chicken"))?.id, tj[1]],
        "adult2",
      );
      assert.deepEqual(await shop("chicken"), [tj[0], false]);
      assert.equal(
        await num("select count(*) from stock_items"),
        0,
        "moving buys nothing",
      );
      const towels = (
          await as("adult1", (tx) =>
            one<{ id: string }>(
              tx,
              "insert into shopping_items (list_id, source, label) select id, 'manual', 'Paper towels' from shopping_lists where closed_at is null returning id",
            ),
          )
        ).id,
        manual = async (): Promise<
          [string | null | undefined, boolean | undefined]
        > => {
          const x = (await all()).find(
            (y) => y.label.toLowerCase() === "paper towels",
          );
          return [x?.store_name, x?.is_suggested_store];
        };
      assert.deepEqual(await manual(), ["Costco", true]);
      await call("move_item($1,$2)", [towels, tj[1]]);
      assert.deepEqual(await manual(), [tj[0], false]);
      for (const x of (await all()).filter((y) => y.aisle === "produce"))
        await call("move_item($1,$2)", [x.id, tj[1]]);
      await nextList();
      assert.deepEqual(
        await shop("pasta"),
        ["Costco", true],
        "the aisle counts before the longest list",
      );
      await call("check_item($1,true)", [towels]);
      await call("check_item($1,true)", [(await line("rice"))?.id]);
      await nextList();
      await as("adult1", (tx) =>
        tx.query(
          "insert into shopping_items (list_id, source, label) select id, 'manual', 'paper towels' from shopping_lists where closed_at is null",
        ),
      );
      assert.deepEqual(
        await manual(),
        [tj[0], false],
        "the next list remembers",
      );
      assert.deepEqual(await shop("chicken"), [tj[0], false]);
      l = await all();
      assert.ok(l.every((x) => x.store_name !== null));
      await assert.rejects(
        call("move_item($1,$2)", [randomUUID(), costco]),
        code("P0002"),
      );
      await clean();
      await plan("pasta", day(1), "dinner", WHO);
      await call("create_shopping_list($1)", [days(today, day(3))]);
      await call("check_item($1,true)", [(await line("pasta"))?.id]);
      assert.ok((await grams("pasta")) > 0, "bought");
      assert.deepEqual(
        [
          (await line("pasta"))?.is_suggested_store,
          await num("select count(*) from product_stores"),
        ],
        [true, 0],
        "a tick alone does not turn a suggestion into the usual shop",
      );
      await call("check_item($1,true,null,$2)", [
        (await line("tomato"))?.id ?? (await line("pasta"))?.id,
        costco,
      ]);
      assert.equal(
        await num("select count(*) from product_stores"),
        1,
        "a tick at a shop does",
      );
    });
    test("shopping: ticks survive plan changes, more need reopens the line, dropped food leaves, hand-written lines move to the next list", async () => {
      await clean();
      const a = await plan("chickenRice", day(1), "dinner", WHO);
      await plan("stew", day(2), "dinner", WHO);
      const list = await call("create_shopping_list($1)", [
        days(today, day(4)),
      ]);
      assert.equal(
        await call("create_shopping_list($1)", [days(today, day(4))], "adult2"),
        list,
        "one open list",
      );
      await as("adult1", (tx) =>
        tx.query(
          "insert into shopping_items (list_id, source, label, note) values ($1,'manual','Paper towels','2 rolls')",
          [list],
        ),
      );
      const c = await line("chicken"),
        part = 300;
      await call("check_item($1, true, $2)", [c?.id, part], "adult2");
      await call("sync_shopping_list()");
      let l = await line("chicken");
      assert.equal(viewOf(l), "open_more");
      near(Number(l?.need_g), Number(c?.need_g), 5, "still the same total");
      await call("check_item($1, true)", [c?.id]);
      assert.equal(viewOf(await line("chicken")), "done");
      assert.equal(
        await grams("chicken"),
        part + buyAmount(Number(c?.need_g) - part, 680),
      );
      await plan("chickenRice", day(3), "dinner", WHO, { extra: 6 });
      assert.equal(viewOf(await line("chicken")), "open_more", "a bigger plan");
      await cancel(a);
      assert.ok(await line("tomatoes"));
      assert.equal(viewOf(await line("cucumber")), "open");
      for (const json of (
        await db.query<Row>(
          "select id, date::text, slot, recipe_id, title from planned_meals",
        )
      ).rows)
        await cancel({ id: String(json.id), json });
      l = await line("chicken");
      assert.equal(viewOf(l), "not_needed", "bought, not needed now");
      assert.equal(viewOf(await line("beef")), "not on the list");
      await call("close_shopping_list($1)", [list]);
      await call("close_shopping_list($1)", [list]);
      const next = await call("create_shopping_list()");
      assert.notEqual(next, list);
      assert.deepEqual(
        (
          await db.query(
            "select label from shopping_items where list_id = $1",
            [next],
          )
        ).rows,
        [{ label: "Paper towels" }],
        "a list without days",
      );
    });

    test("import: product, better macros, alias, recipe and stock are saved together, a second tap does nothing, a failure saves nothing", async () => {
      await clean();
      const make = async (): Promise<string> =>
        as(
          "adult1",
          async (tx) =>
            (
              await one<{ id: string }>(
                tx,
                "insert into imports (kind, photo_ids, status, draft) values ('recipe', array[gen_random_uuid()], 'ready', '{}') returning id",
              )
            ).id,
        );
      const id = await make(),
        tofu = randomUUID(),
        soup = randomUUID(),
        body = {
          products: [
            {
              id: tofu,
              name: "Firm tofu",
              aisle: "produce",
              food_group: "soy",
              location: "fridge",
              nutrition_source: "label",
              per_100g: { kcal: 130, protein_g: 14, carbs_g: 2, fat_g: 7 },
              pack_g: 397,
            },
          ],
          nutrition: [
            {
              product_id: P("basil"),
              source: "generic",
              per_100g: { kcal: 23, protein_g: 3.2, carbs_g: 1, fat_g: 0.6 },
              ref: "fdc:2",
            },
          ],
          aliases: [{ alias: " Extra Firm Tofu ", product_id: tofu }],
          recipes: [
            { ...recipeJson(RECIPES.soup, { id: soup, source_type: "photo" }) },
          ],
          stock: [
            { product_id: tofu, location: "fridge", amount: 2, unit: "pack" },
          ],
        };
      assert.equal(
        await call("save_import($1,$2)", [id, JSON.stringify(body)]),
        true,
      );
      assert.equal(
        await call("save_import($1,$2)", [id, JSON.stringify(body)], "adult2"),
        false,
      );
      assert.equal(
        await num(
          "select count(*) from products where id = $1 and import_id = $2",
          [tofu, id],
        ),
        1,
      );
      assert.equal(
        await num(
          "select count(*) from product_aliases where alias = 'extra firm tofu'",
        ),
        1,
      );
      assert.equal(
        await num(
          "select count(*) from recipes where id = $1 and source_type = 'photo'",
          [soup],
        ),
        1,
      );
      assert.equal(
        await num("select est_g from stock_amounts where product_id = $1", [
          tofu,
        ]),
        794,
      );
      assert.equal(
        await num(
          "select missing_count from recipe_nutrition where recipe_id = $1",
          [R("pasta")],
        ),
        0,
      );
      const bad = await make(),
        other = randomUUID();
      await assert.rejects(
        call("save_import($1,$2)", [
          bad,
          JSON.stringify({
            products: [{ ...body.products[0], id: other }],
            recipes: [{ title: "Broken", servings: 0 }],
          }),
        ]),
        code("23514"),
      );
      assert.equal(
        await num("select count(*) from products where id = $1", [other]),
        0,
      );
    });
    test("round trip: every field of the reviewed shapes reaches its column", async () => {
      await clean();
      const [imp, prod, rec, part, photo] = Array.from({ length: 5 }, () =>
        randomUUID(),
      ) as [string, string, string, string, string];
      await as("adult1", (tx) =>
        tx.query(
          "insert into imports (id, photo_ids, status, draft) values ($1, array[gen_random_uuid()], 'ready', '{}')",
          [imp],
        ),
      );
      const label: LabelDraft = {
        labelFormat: "us",
        basis: "per_serving",
        servingSize: 30,
        servingUnit: "g",
        servingText: "1 oz",
        nutritionFor: "as_sold",
        nutrients: [
          {
            nutrient: "protein",
            amount: 6,
            unit: "g",
            printed: "6 g",
            qualifier: "exact",
          },
        ],
        otherColumn: { basis: "none", nutrients: [] },
      };
      const per100g = {
        kcal: 590,
        proteinG: 21,
        carbsG: 9,
        fatG: 50,
        fiberG: 12,
        satFatG: 4,
        sugarsG: 5,
        sodiumMg: 3,
      };
      const input = SaveImportInput.parse({
        products: [
          {
            id: prod,
            name: "Almonds",
            brand: "Test brand",
            aisle: "snacks",
            foodGroup: "other",
            nutritionSource: "label",
            nutritionRef: "fdc:9",
            per100g,
            densityGPerMl: 0.6,
            cookYield: 0.9,
            usableFraction: 0.95,
            packG: 454,
            portionG: 30,
            pieceG: 1.2,
            boosterG: 30,
            isSupplement: true,
            importId: imp,
            measures: [{ unit: "cup", grams: 143, source: "label" }],
            isStaple: true,
            neverBuy: true,
            location: "freezer",
            barcode: "012345678905",
            photoId: photo,
            labelAsPrinted: {
              ...label,
              name: "Almonds",
              brand: null,
              aisle: "snacks",
              netAmount: 16,
              netUnit: "oz",
              drainedAmount: null,
              piecesPerPack: null,
              barcode: null,
              needsCheck: [],
            },
          },
        ],
        nutrition: [
          {
            productId: P("oats"),
            source: "label",
            per100g,
            ref: null,
            labelAsPrinted: label,
          },
        ],
        aliases: [{ alias: "Almonds, Whole", productId: prod }],
        recipes: [
          {
            id: rec,
            title: "Almond bowl",
            servings: 2.5,
            totalMinutes: 15,
            slots: ["breakfast", "lunch"],
            tags: ["quick"],
            shortTitle: "Almond bowl",
            steps: [
              { title: "Mix it", text: "Mix.", minutes: 5 },
              { title: null, text: "Eat.", minutes: null },
            ],
            sourceType: "search",
            sourceUrl: "https://example.com/bowl",
            sourceSite: "Example",
            statedPerServing: label.nutrients,
            photoId: photo,
            importId: imp,
            components: [
              {
                id: part,
                name: "Bowl",
                role: "mixed",
                cookedWeightG: 410,
                ingredients: [
                  {
                    productId: prod,
                    grams: 60,
                    quantity: 2,
                    unit: "oz",
                    gramsSource: "measure",
                    preparation: "chopped",
                    optional: true,
                    amountOpen: false,
                  },
                ],
              },
            ],
          },
        ],
        stock: [
          {
            productId: prod,
            location: "freezer",
            amount: {
              amount: 2,
              unit: "pack",
              level: null,
              packG: 907,
              isRough: false,
            },
            needsCheck: false,
            isStaple: null,
          },
          {
            productId: P("rice"),
            location: "cupboard",
            amount: {
              amount: null,
              unit: null,
              level: "half",
              packG: 2000,
              isRough: true,
            },
            needsCheck: true,
            isStaple: true,
          },
        ],
      });
      assert.equal(
        await call("save_import($1,$2)", [
          imp,
          JSON.stringify(importJson(input)),
        ]),
        true,
      );
      const row = async (
        t: string,
        where: string,
        p: unknown[],
      ): Promise<Row> => {
        const { j } = await one<{ j: Row }>(
          db,
          `select to_jsonb(x) - 'household_id' - 'created_at' - 'updated_at' - 'archived_at' j from ${t} x where ${where}`,
          p,
        );
        return j;
      };
      const p0 = input.products[0];
      assert.ok(p0);
      const { per100g: macros, labelAsPrinted, measures, ...flat } = p0;
      const cols = (o: object): Row =>
        Object.fromEntries(Object.entries(o).map(([k, v]) => [snake(k), v]));
      assert.deepEqual(
        await row("products", "id = $1", [prod]),
        { ...cols(flat), ...cols(macros ?? {}), label: labelAsPrinted },
        "no column forgotten, no field lost",
      );
      assert.deepEqual(
        (
          await db.query(
            "select unit, grams::float8 grams, source from product_measures where product_id = $1",
            [prod],
          )
        ).rows,
        measures,
      );
      const {
          source_key: key,
          stated_nutrition: stated,
          version: _version, // counts the saves; nobody reviews it
          ...r
        } = await row("recipes", "id = $1", [rec]),
        r0 = input.recipes[0];
      assert.ok(r0);
      const { components, statedPerServing, ...head } = r0;
      assert.deepEqual(r, cols(head));
      assert.deepEqual(stated, statedPerServing);
      assert.equal(key, "example.com/bowl");
      const c0 = components[0];
      assert.ok(c0);
      const { ingredients, ...c } = c0;
      assert.deepEqual(await row("recipe_components", "id = $1", [part]), {
        ...cols(c),
        recipe_id: rec,
        position: 0,
      });
      const { id: _, ...i } = await row(
        "recipe_ingredients",
        "component_id = $1",
        [part],
      );
      assert.deepEqual(i, {
        ...cols(ingredients[0] ?? {}),
        component_id: part,
        position: 0,
      });
      for (const s of input.stock) {
        const { amount, unit, level, pack_g, is_rough, location, needs_check } =
          await row("stock_items", "product_id = $1", [s.productId]);
        assert.deepEqual(
          { amount, unit, level, pack_g, is_rough, location, needs_check },
          {
            ...cols(s.amount),
            location: s.location,
            needs_check: s.needsCheck,
          },
        );
      }
      assert.equal(
        (await row("products", "id = $1", [P("rice")])).is_staple,
        true,
        "the switch on the scan row",
      );
      const oats = await row("products", "id = $1", [P("oats")]);
      assert.deepEqual(
        [oats.protein_g, oats.nutrition_source, oats.label],
        [21, "label", label],
      );
      await db.query("delete from recipes where id = $1", [rec]);
      await call("set_product_nutrition($1,'generic',$2,null,true)", [
        P("oats"),
        JSON.stringify({
          kcal: 379,
          protein_g: 13,
          carbs_g: 58,
          fat_g: 6.5,
          fiber_g: 10,
        }),
      ]);
    });
    test("one person: everything can be exported and disappears with them; the others stay", async () => {
      await clean();
      const m = await plan("chickenRice", today, "dinner", WHO, {
        boosters: [
          { eater_id: E("teen"), product_id: P("yogurt"), grams: 200 },
        ],
      });
      await eat(m);
      await call("set_usual_meals($1,$2)", [
        E("teen"),
        JSON.stringify([
          { weekday: 1, slot: "lunch", estimate: guess("Canteen", 800, 30) },
        ]),
      ]);
      const x = (await call("export_eater($1)", [E("teen")])) as {
        usual_meals: unknown[];
        planned: unknown[];
        eaten: { items: unknown[] }[];
      };
      assert.equal(x.planned.length, 1);
      assert.equal(x.eaten[0]?.items.length, 4);
      assert.equal(x.usual_meals.length, 1);
      assert.equal(
        await as(
          "outsider",
          async (tx) =>
            (
              await one<{ r: unknown }>(tx, "select export_eater($1) r", [
                E("teen"),
              ])
            ).r,
        ),
        null,
      );
      const temp = (
        await as("adult1", (tx) =>
          one<{ id: string }>(
            tx,
            "insert into eaters (name) values ('Guest') returning id",
          ),
        )
      ).id;
      await record(
        null,
        [{ eater_id: temp, status: "skipped" }],
        today,
        "lunch",
      );
      await as("adult1", (tx) =>
        tx.query("delete from eaters where id = $1", [temp]),
      );
      assert.equal(
        await num("select count(*) from intake_meals where eater_id = $1", [
          temp,
        ]),
        0,
      );
      assert.equal(await num("select count(*) from intake_meals"), 3);
      const old = await plan("stew", day(-2), "dinner", WHO);
      await eat(old);
      assert.equal(
        Number(await call("delete_eater_history($1,$2)", [E("teen"), today])),
        1,
      );
      assert.equal(
        await num("select count(*) from portions where planned_meal_id = $1", [
          old.id,
        ]),
        2,
        "the others keep theirs",
      );
      assert.equal(
        await num("select count(*) from intake_meals where eater_id = $1", [
          E("teen"),
        ]),
        1,
        "today stays",
      );
      const every = (kcal: number): string =>
          JSON.stringify(
            [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
              weekday,
              slot: "lunch",
              estimate: guess("Canteen", kcal, 30),
            })),
          ),
        usual = async (d: string): Promise<number> =>
          Number((await total("teen", d)).kcal ?? -1);
      await clean();
      await call("set_usual_meals($1,$2)", [E("teen"), every(800)]);
      await db.exec(
        "update usual_meals set effective_from = effective_from - 20",
      );
      await call("set_usual_meals($1,$2)", [E("teen"), every(1000)]);
      await db.exec(
        "update usual_meals set effective_from = effective_from - 5",
      );
      assert.deepEqual(
        [await usual(day(-8)), await usual(day(-4)), await usual(day(-1))],
        [800, 1000, 1000],
      );
      await call("delete_eater_history($1,$2)", [E("teen"), day(-2)]);
      assert.deepEqual(
        [await usual(day(-8)), await usual(day(-4)), await usual(day(-1))],
        [-1, -1, 1000],
        "deleted days do not fill up again with the usual guess",
      );
    });
    test("one person: deleting history needs a date, takes past days only, and first lets past meals take their food", async () => {
      await clean();
      await assert.rejects(
        call("delete_eater_history($1, null)", [E("teen")]),
        code("22004"),
      );
      await stock("chicken", { amount: 3000, unit: "g" });
      await counted("3 days");
      const alone = await plan("chickenRice", day(-1), "dinner", ["teen"]);
      await plan("chickenRice", day(1), "dinner", ["teen"]);
      await record(
        null,
        [{ eater_id: E("teen"), status: "skipped" }],
        day(-1),
        "lunch",
      );
      const after = await grams("chicken");
      assert.ok(after < 3000);
      await db.exec(
        "delete from stock_uses; update planned_meals set is_settled = false; update stock_items set amount = 3000",
      );
      assert.equal(
        Number(await call("delete_eater_history($1,$2)", [E("teen"), day(5)])),
        1,
        "counts records, not assumed meals",
      );
      near(await grams("chicken"), after, 1, "eaten before it was forgotten");
      const t = await total("teen", day(-1));
      assert.deepEqual(
        [t.label, t.assumed, t.kcal],
        ["unknown", 0, null],
        "the day stays empty",
      );
      assert.equal(
        await num("select count(*) from portions where planned_meal_id = $1", [
          alone.id,
        ]),
        0,
      );
      assert.ok(
        Number((await total("teen", day(1))).planned_kcal) > 100,
        "the plan ahead stays",
      );
    });
    test("two phones: every function that writes several tables takes the household lock first", async () => {
      await clean();
      const m = await plan("chickenRice", day(1), "dinner", WHO),
        id = m.id,
        j = JSON.stringify(m.json),
        list = await call("create_shopping_list($1)", [days(today, day(2))]),
        item = (await line("chicken"))?.id,
        part = (
          await one<{ id: string }>(
            db,
            "select id from planned_components where planned_meal_id = $1 limit 1",
            [id],
          )
        ).id,
        n: string[] = [];
      const imp = await as(
        "adult1",
        async (tx) =>
          (
            await one<{ id: string }>(
              tx,
              "insert into imports (kind, photo_ids, status, draft) values ('stock', array[gen_random_uuid()], 'ready', '{}') returning id",
            )
          ).id,
      );
      for (const [f, p] of [
        ["weigh_component($1,500)", [part]],
        ["save_import($1,'{}')", [imp]],
        ["sync_shopping_list()", []],
        ["create_shopping_list()", []],
        ["set_stock('[]')", []],
        ["check_item($1,true)", [item]],
        ["answer_check($1,true)", [item]],
        ["set_product_nutrition($1,'missing','{}')", [P("basil")]],
        ["save_plan($1)", [`[${j}]`]],
        ["replace_meal($1,$1)", [j]],
        ["set_usual_meals($1,'[]')", [E("teen")]],
        ["setup_eaters('[]')", []],
        ["settle_past_meals()", []],
        ["home_check(array[$1::date])", [today]],
        ["move_item($1,$2)", [item, sid.get("Costco")]],
        ["cancel_for_eater($1,$2,$3)", [id, j, E("teen")]],
        ["record_intake($1,$2,'[]')", [id, j]],
        ["confirm_meal($1,$2)", [id, j]],
        ["unconfirm_meal($1)", [id]],
        ["cancel_meal($1,$2)", [id, j]],
      ] as [string, unknown[]][])
        await as("adult1", async (tx) => {
          await tx.query(`select ${f}`, p);
          if (
            (
              await one<{ n: number }>(
                tx,
                "select count(*)::int n from pg_locks where locktype = 'advisory'",
              )
            ).n === 1
          )
            n.push(f.split("(")[0] ?? "");
        });
      assert.equal(new Set(n).size, 20, n.join());
      assert.ok(list);
      const body = (f: string): string =>
        readFileSync(SCHEMA, "utf8")
          .split(`create function public.${f}(`)[1]
          ?.split("end $$;")[0] ?? "";
      for (const f of n)
        if (f !== "settle_past_meals")
          assert.match(
            body(f),
            /\nbegin\n {2}perform private\.lock_household\(\);/,
            `${f} does something before the lock`,
          );
      const src = readFileSync(SCHEMA, "utf8"),
        writes = [
          ...src.matchAll(/create function public\.(\w+)\([\s\S]*?\$\$;/g),
        ]
          .filter(
            (x) =>
              /private\.(change_stock|use_stock|put_back|take_stock|write_planned_meal|unlink_leftover)|sync_shopping_list\(\);/.test(
                x[0],
              ) && !/private\.(lock_household|settle)\(\)/.test(x[0]),
          )
          .map((x) => x[1]);
      assert.deepEqual(writes, [], "a new function forgot the lock");
    });
    test("constraints reject impossible data", async () => {
      const bad = (sql: string, p: unknown[] = []): Promise<void> =>
        assert.rejects(
          as("adult1", (tx) => tx.query(sql, p)),
          code("23514"),
          sql,
        );
      await bad(
        "insert into products (name, nutrition_source, kcal) values ('x','label',100)",
      );
      await bad(
        "insert into products (name, nutrition_source, kcal, protein_g, carbs_g, fat_g) values ('x','label',400,60,60,10)",
      );
      await bad(
        "insert into reactions (eater_id, reaction, from_date, until_date) values ($1,'dislike',$2,$2)",
        [E("teen"), today],
      );
      await bad(
        "insert into planned_meals (date, slot, title) values ($1,'snack','x')",
        [today],
      );
      await bad(
        "insert into eater_targets (eater_id, effective_from, kcal_min, kcal_target, protein_g) values ($1,'2026-06-01',2500,2300,90)",
        [E("teen")],
      );
      await bad("insert into imports (status) values ('uploaded')");
      for (const c of [
        "212345678901",
        "2123456789012",
        "0212345678901",
        "1234",
      ])
        await bad("insert into products (name, barcode) values ('x', $1)", [c]);
      await as("adult1", (tx) =>
        tx.query(
          "insert into products (name, barcode) values ('Leading zero', '036000291452')",
        ),
      );
      assert.equal(
        await num(
          "select count(*) from products where barcode = '036000291452'",
        ),
        1,
      );
      await db.query("delete from products where barcode = '036000291452'");
      await bad(
        "insert into shopping_lists (dates) select array_agg($1::date + g) from generate_series(0, 31) g",
        [today],
      );
      await bad(
        "insert into imports (status, source_url) values ('ready','https://example.com')",
      );
    });
    test("this is the Postgres version it says, also after an update of the package", async () => {
      const { v } = await one<{ v: string }>(
        db,
        "select current_setting('server_version_num') v",
      );
      assert.equal(`Postgres ${v.slice(0, 2)}`, label);
    });
    test("structure: every foreign key has an index", async () => {
      assert.deepEqual(
        (
          await db.query(
            "select c.conrelid::regclass::text t, c.conname c from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])",
          )
        ).rows,
        [],
      );
    });

    test("live updates: the household hears which table changed, once per save; nobody else can listen, and nobody can send", async () => {
      const names = async (sql: string) =>
        (await db.query<{ t: string }>(sql)).rows.map((r) => r.t);
      // Whoever listens to the tables themselves hears nothing: that way has no rule for deleted rows.
      assert.deepEqual(
        await names("select tablename t from pg_publication_tables"),
        [],
      );
      assert.deepEqual(
        await names(
          "select tgrelid::regclass::text t from pg_trigger where tgname = 'announce_change' order by 1",
        ),
        [
          "intake_meals",
          "planned_meal_eaters",
          "planned_meals",
          "shopping_items",
          "shopping_lists",
          "shopping_visits",
          "stock_items",
        ],
      );

      const sent = async (change: string) => {
        await db.exec(`delete from realtime.messages; ${change}`);
        return (
          await db.query<{ topic: string; payload: unknown }>(
            "select topic, event, payload, private from realtime.messages order by topic",
          )
        ).rows;
      };
      const message = (household: string) => ({
        topic: `household:${household}`,
        event: "change",
        payload: { table: "shopping_lists" },
        private: true,
      });
      const lists = (household: string) =>
        `insert into public.shopping_lists (household_id, closed_at) select '${household}', '2100-01-01' from generate_series(1, 3)`;
      const both = [message(H1), message(H2)].sort((x, y) =>
        x.topic < y.topic ? -1 : 1,
      );
      assert.deepEqual(await sent(`${lists(H1)}; ${lists(H2)}`), both);
      assert.deepEqual(
        await sent(
          "update public.shopping_lists set household_id = '" +
            H2 +
            "' where closed_at = '2100-01-01' and household_id <> '" +
            H2 +
            "'",
        ),
        both,
        "a row that changes household",
      );
      assert.deepEqual(
        await sent(
          "delete from public.shopping_lists where closed_at = '2100-01-01'",
        ),
        [message(H2)],
      );
      // Its rows in other tables go with the meal, and each table is announced, once, to the right household.
      const cascade = await sent(
        `delete from public.planned_meals where id = (select planned_meal_id from public.planned_meal_eaters where household_id = '${H1}' group by 1 having count(*) > 1 order by 1 limit 1)`,
      );
      const tables = cascade.map((row) => {
        assert.equal(row.topic, `household:${H1}`);
        return JSON.stringify(row.payload);
      });
      assert.ok(tables.includes('{"table":"planned_meals"}'));
      assert.ok(tables.includes('{"table":"planned_meal_eaters"}'));
      assert.equal(new Set(tables).size, tables.length);
      await sent(`${lists(H1)}; ${lists(H2)}`);

      const hears = (who: keyof typeof U | "anon", household: string) =>
        as(who, async (tx) => {
          const topic = `household:${household}`;
          await tx.query("select set_config('realtime.topic', $1, true)", [
            topic,
          ]);
          const { rows } = await tx.query<{ topic: string }>(
            "select topic from realtime.messages",
          );
          // Messages of both households are there. Whoever asks for one topic reads no other.
          for (const row of rows) assert.equal(row.topic, topic, who);
          return rows.length > 0;
        });
      assert.equal(await hears("adult1", H1), true);
      assert.equal(await hears("adult2", H1), true);
      assert.equal(await hears("neighbour", H2), true);
      assert.equal(await hears("adult1", H2), false);
      for (const who of ["neighbour", "outsider", "anon"] as const)
        assert.equal(await hears(who, H1), false, who);
      for (const who of ["adult1", "neighbour", "outsider", "anon"] as const)
        await assert.rejects(
          as(who, (tx) =>
            tx.query("select realtime.send('{}', 'change', $1, true)", [
              `household:${H1}`,
            ]),
          ),
          code("42501"),
          who,
        );
    });

    test("live updates: a change that cannot be announced is saved all the same", async () => {
      const save = async (what: string) => {
        const id = randomUUID();
        await as("adult1", (tx) =>
          tx.query(
            "insert into shopping_lists (id, closed_at) values ($1, '2100-01-02')",
            [id],
          ),
        );
        assert.equal(
          await num("select count(*) from shopping_lists where id = $1", [id]),
          1,
          what,
        );
      };
      const send = "realtime.send(jsonb, text, text, boolean)";
      await db.exec(`alter function ${send} rename to kept`);
      await save("send() is missing");
      await db.exec(
        "create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as 'begin raise exception ''down''; end'",
      );
      await save("send() fails");
      await db.exec(
        `drop function ${send}; alter function realtime.kept(jsonb, text, text, boolean) rename to send; alter schema realtime rename to away`,
      );
      await save("Realtime is not there at all");
      await db.exec(
        "alter schema away rename to realtime; delete from realtime.messages",
      );
      await save("all is well again");
      assert.equal(await num("select count(*) from realtime.messages"), 1);
    });
  });
