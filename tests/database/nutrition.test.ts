// Protein per food and new targets, on every migration in a throwaway Postgres 17. Run: pnpm test:db
// The food has round numbers, so every expected gram below was worked out by hand, not by the code under test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { PGlite } from "pglite17";

const ME = randomUUID();
const STRANGER = randomUUID();
const adult = randomUUID();
const teen = randomUUID();
const chicken = randomUUID();
const rice = randomUUID();
const milk = randomUUID();
const yogurt = randomUUID();
const basil = randomUUID();
const bowl = randomUUID();
const part = randomUUID();
const sauce = randomUUID();

type Row = Record<string, unknown>;
let db: PGlite;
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
const call = async (sql: string, ...params: unknown[]) =>
  (await as(ME, `select ${sql} as r`, params))[0]?.r;
const day = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** 300 g chicken (20%) and 100 g rice (5%) weigh 500 g cooked: 60 + 5 = 65 g of protein, 13 g per 100 g. The sauce is yogurt with basil. */
const recipe = (ingredients: Row[], withSauce = true) =>
  call(
    "save_recipe($1)",
    JSON.stringify({
      id: bowl,
      title: "Chicken bowl",
      servings: 2,
      slots: ["dinner"],
      steps: [],
      components: [
        {
          id: part,
          name: "Bowl",
          role: "mixed",
          cooked_weight_g: 500,
          ingredients,
        },
        ...(withSauce
          ? [
              {
                id: sauce,
                name: "Sauce",
                role: "sauce",
                cooked_weight_g: 100,
                ingredients: [
                  { product_id: yogurt, grams: 100, unit: "g" },
                  { product_id: basil, grams: 5, unit: "g" },
                ],
              },
            ]
          : []),
      ],
    }),
  );
const USUAL = [
  { product_id: chicken, grams: 300, unit: "g" },
  { product_id: rice, grams: 100, unit: "g" },
];

/** The adult gets 200 g bowl, 50 g sauce and 250 g milk: 24 chicken + 2 rice + 5 yogurt + 10 milk = 41 g. The teen gets 100 g bowl. */
const meal = (date: string, more: Row = {}) => ({
  id: randomUUID(),
  date,
  slot: "dinner",
  recipe_id: bowl,
  title: "Chicken bowl",
  eaters: [{ eater_id: adult }, { eater_id: teen }],
  components: [
    {
      recipe_component_id: part,
      position: 0,
      name: "Bowl",
      role: "mixed",
      batch_factor: 0.6,
      cooked_g: 300,
      kcal: 140,
      protein_g: 13,
      carbs_g: 5,
      fat_g: 6,
    },
    {
      recipe_component_id: sauce,
      position: 1,
      name: "Sauce",
      role: "sauce",
      batch_factor: 0.5,
      cooked_g: 50,
      kcal: 70,
      protein_g: 10,
      carbs_g: 4,
      fat_g: 2,
      missing_count: 1,
    },
  ],
  portions: [
    { position: 0, eater_id: adult, grams: 200 },
    { position: 1, eater_id: adult, grams: 50 },
    { position: 0, eater_id: teen, grams: 100 },
  ],
  boosters: [{ eater_id: adult, product_id: milk, grams: 250 }],
  ...more,
});
type Meal = ReturnType<typeof meal>;
const plan = async (...meals: Meal[]) =>
  assert.equal(await call("save_plan($1)", JSON.stringify(meals)), "saved");
const eat = async (m: Meal, status: string, items: Row[] = [], eater = adult) =>
  assert.equal(
    await call(
      "record_intake($1, $2, $3)",
      m.id,
      JSON.stringify(m),
      JSON.stringify([{ eater_id: eater, status, items }]),
    ),
    "recorded",
  );
const partOf = async (m: Meal, name: string) =>
  (
    await as(
      ME,
      "select id from planned_components where planned_meal_id = $1 and name = $2",
      [m.id, name],
    )
  )[0]?.id;

/** { "Chicken": 24, ... } for one person and some days. It must add up to day_totals(), whatever the case. */
const sources = async (from: string, to = from, who = adult) => {
  const rows = await as(
    ME,
    "select kind, name, protein_g::float8 as g from protein_sources($1, $2, $3)",
    [from, to, who],
  );
  const [total] = await as(
    ME,
    "select coalesce(sum(protein_g), 0)::float8 as g from day_totals($1, $2, $3)",
    [from, to, who],
  );
  const sum = rows.reduce((n, row) => n + Number(row.g), 0);
  assert.ok(
    Math.abs(sum - Number(total?.g)) < 1e-9,
    `${sum} in foods, ${total?.g} in day_totals`,
  );
  return Object.fromEntries(
    rows.map(({ kind, name, g }) => [
      kind === "elsewhere" ? "(elsewhere)" : name,
      Math.round(Number(g) * 1e6) / 1e6,
    ]),
  );
};
const AS_PLANNED = { Chicken: 24, Milk: 10, Yogurt: 5, Rice: 2 };

before(async () => {
  db = new PGlite();
  const sql = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(readFileSync(new URL("shim.sql", import.meta.url), "utf8"));
  await db.exec("create schema private");
  for (const file of readdirSync(sql).sort())
    if (file.endsWith(".sql") && !file.endsWith("_auth_gate.sql"))
      await db.exec(readFileSync(new URL(file, sql), "utf8"));
  for (const id of [ME, STRANGER])
    await db.query("insert into auth.users values ($1)", [id]);
  await db.exec("set time zone 'UTC'; update households set timezone = 'UTC'");
  await db.query(
    "insert into household_members (household_id, user_id) select id, $1 from households",
    [ME],
  );
  await call(
    "setup_eaters($1)",
    JSON.stringify([
      { id: adult, name: "Adult 1", is_me: true },
      { id: teen, name: "Teen", target_mode: "floor" },
    ]),
  );
  for (const [id, name, protein] of [
    [chicken, "Chicken", 20],
    [rice, "Rice", 5],
    [milk, "Milk", 4],
    [yogurt, "Yogurt", 10],
    [basil, "Basil", null],
  ])
    await call(
      "save_product($1)",
      JSON.stringify({
        id,
        name,
        nutrition_source: protein === null ? "missing" : "label",
        per_100g:
          protein === null
            ? null
            : { kcal: 100, protein_g: protein, carbs_g: 5, fat_g: 5 },
      }),
    );
});

beforeEach(async () => {
  await db.exec(
    "delete from intake_meals; delete from planned_meals; delete from eater_targets; delete from usual_meals",
  );
  // In effect since long ago: a normal dinner is 40% of 2,000 kcal, 15% of it from protein = 30 g.
  await db.query(
    "insert into eater_targets (eater_id, household_id, effective_from, kcal_min, kcal_target, kcal_max, protein_g) select $1, id, '2020-01-01', 1850, 2000, 2150, 100 from households",
    [adult],
  );
  await recipe(USUAL);
});

describe("protein per food", () => {
  test("a meal nobody touched: parts are divided over their ingredients, sides count, food without nutrition gives nothing", async () => {
    await plan(meal(day(-3)));
    assert.deepEqual(await sources(day(-3)), AS_PLANNED);
    assert.deepEqual(await sources(day(-3), day(-3), teen), {
      Chicken: 12,
      Rice: 1,
    });
  });

  test("somebody confirmed the meal: the same foods", async () => {
    const m = meal(day(-3));
    await plan(m);
    assert.equal(
      await call("confirm_meal($1, $2)", m.id, JSON.stringify(m)),
      "confirmed",
    );
    assert.deepEqual(await sources(day(-3)), AS_PLANNED);
  });

  test("ate less, and something on top", async () => {
    const m = meal(day(-3));
    await plan(m);
    await eat(m, "changed", [
      { planned_component_id: await partOf(m, "Bowl"), grams: 100 },
      { product_id: yogurt, grams: 150 },
    ]);
    // Half of the bowl, no sauce, no milk, 150 g of yogurt.
    assert.deepEqual(await sources(day(-3)), {
      Yogurt: 15,
      Chicken: 12,
      Rice: 1,
    });
  });

  test("ate nothing", async () => {
    const m = meal(day(-3));
    await plan(m);
    await eat(m, "skipped");
    assert.deepEqual(await sources(day(-3)), {});
  });

  test("the pot was weighed: other grams, the same protein", async () => {
    const m = meal(day(-3));
    await plan(m);
    await call("weigh_component($1, 240, false)", await partOf(m, "Bowl"));
    assert.deepEqual(await sources(day(-3)), AS_PLANNED);
  });

  test("leftovers count on the day they are eaten", async () => {
    const first = meal(day(-4));
    const later = meal(day(-3), { leftover_of: first.id });
    await plan(first, later);
    assert.deepEqual(await sources(day(-3)), AS_PLANNED);
    assert.deepEqual(await sources(day(-4), day(-3)), {
      Chicken: 48,
      Milk: 20,
      Yogurt: 10,
      Rice: 4,
    });
  });

  test("guesses are meals elsewhere; typed numbers keep their name", async () => {
    const guess = {
      name: "Small meal",
      source: "size",
      kcal_low: 400,
      kcal: 500,
      kcal_high: 600,
      protein_low: 10,
      protein_g: 20,
      protein_high: 30,
    };
    const [normal, sized, typed, away, noRecipe] = [
      meal(day(-7)),
      meal(day(-6)),
      meal(day(-5)),
      meal(day(-4), {
        eaters: [
          { eater_id: adult, status: "away", estimate: guess },
          { eater_id: teen },
        ],
        portions: [{ position: 0, eater_id: teen, grams: 100 }],
        boosters: [],
      }),
      meal(day(-3), {
        recipe_id: null,
        title: "Pizza night",
        components: [],
        portions: [],
        boosters: [],
      }),
    ];
    await plan(normal, sized, typed, away, noRecipe);
    await eat(normal, "elsewhere");
    await eat(sized, "elsewhere", [guess]);
    await eat(typed, "elsewhere", [
      { name: "Burrito", source: "typed", kcal: 700, protein_g: 35 },
    ]);
    assert.deepEqual(await sources(day(-7)), { "(elsewhere)": 30 });
    assert.deepEqual(await sources(day(-6)), { "(elsewhere)": 20 });
    assert.deepEqual(await sources(day(-5)), { Burrito: 35 });
    assert.deepEqual(await sources(day(-4)), { "(elsewhere)": 20 });
    assert.deepEqual(await sources(day(-3)), { "(elsewhere)": 30 });
    assert.deepEqual(await sources(day(-7), day(-3)), {
      "(elsewhere)": 100,
      Burrito: 35,
    });
  });

  test("a recipe that changed later keeps the grams of the day", async () => {
    await plan(meal(day(-3)));
    // The bowl is chicken only now, and the sauce is gone.
    await recipe([{ product_id: chicken, grams: 100, unit: "g" }], false);
    assert.deepEqual(await sources(day(-3)), {
      Chicken: 26,
      Milk: 10,
      Sauce: 5,
    });
  });

  test("today counts what was recorded, and nothing that is only planned", async () => {
    const m = meal(day(0));
    await plan(m, meal(day(1)));
    assert.deepEqual(await sources(day(0), day(1)), {});
    await eat(m, "as_planned");
    assert.deepEqual(await sources(day(0), day(1)), AS_PLANNED);
  });

  test("a stranger reads nothing", async () => {
    await plan(meal(day(-3)));
    assert.deepEqual(
      await as(STRANGER, "select * from protein_sources($1, $1)", [day(-3)]),
      [],
    );
  });
});

/** Grams of food without nutrition, per day and meal. null = nobody can tell. */
const missing = async (date: string, who = adult) =>
  Object.fromEntries(
    (
      await as(
        ME,
        "select slot, grams::float8 as g from missing_food($1, $1, $2)",
        [date, who],
      )
    ).map(({ slot, g }) => [
      slot,
      g === null ? null : Math.round(Number(g) * 1e6) / 1e6,
    ]),
  );

describe("how much food without nutrition was eaten", () => {
  /** No product changed since long ago. The trigger would write today's date again. */
  const longAgo = () =>
    db.exec(`alter table products disable trigger products_touch;
      update products set updated_at = '2020-01-01', nutrition_source = 'missing', kcal = null, protein_g = null, carbs_g = null, fat_g = null where id = '${basil}';
      update products set updated_at = '2020-01-01';
      alter table products enable trigger products_touch`);
  beforeEach(longAgo);

  test("a planned plate has its part of the pot: 5 g of basil in 100 g of sauce, 50 g on the plate", async () => {
    await plan(meal(day(-3)));
    assert.deepEqual(await missing(day(-3)), { dinner: 2.5 });
    assert.deepEqual(await missing(day(-3), teen), {}); // no sauce
  });

  test("confirmed, changed, weighed, skipped", async () => {
    const [confirmed, changed, weighed, skipped] = [-6, -5, -4, -3].map((n) =>
      meal(day(n)),
    ) as [Meal, Meal, Meal, Meal];
    await plan(confirmed, changed, weighed, skipped);
    await call("confirm_meal($1, $2)", confirmed.id, JSON.stringify(confirmed));
    // Three times the sauce, and basil on top.
    await eat(changed, "changed", [
      { planned_component_id: await partOf(changed, "Sauce"), grams: 150 },
      { product_id: basil, grams: 4 },
    ]);
    await call(
      "weigh_component($1, 40, false)",
      await partOf(weighed, "Sauce"),
    );
    await eat(skipped, "skipped");
    assert.deepEqual(await missing(day(-6)), { dinner: 2.5 });
    assert.deepEqual(await missing(day(-5)), { dinner: 11.5 });
    assert.deepEqual(await missing(day(-4)), { dinner: 2.5 });
    assert.deepEqual(await missing(day(-3)), {});
  });

  test("a label added later leaves past days as they were, small or large", async () => {
    await plan(meal(day(-3)));
    await call(
      "set_product_nutrition($1, 'label', $2)",
      basil,
      JSON.stringify({ kcal: 20, protein_g: 3, carbs_g: 1, fat_g: 1 }),
    );
    // The day has the same 41 g as before, still without the basil. Only their division follows the new label.
    const now = Object.values(await sources(day(-3))).map(Number);
    assert.ok(Math.abs(now.reduce((a, b) => a + b, 0) - 41) < 1e-5);
    assert.deepEqual(await missing(day(-3)), { dinner: 2.5 });
    // If more than one food changed since, it is the heavier one: rather "at least" once too often.
    await db.query("update products set name = name where id = $1", [yogurt]);
    assert.deepEqual(await missing(day(-3)), { dinner: 50 });
  });

  test("a recipe that lost the ingredient, and words nobody knows: not even a weight", async () => {
    const typed = meal(day(-4));
    await plan(meal(day(-3)), typed);
    await recipe(USUAL, false);
    await eat(typed, "elsewhere", [
      {
        name: "Burrito and something",
        source: "description",
        kcal_low: 400,
        kcal: 500,
        kcal_high: 600,
        protein_low: 10,
        protein_g: 20,
        protein_high: 30,
        missing_count: 1,
      },
    ]);
    assert.deepEqual(await missing(day(-3)), { dinner: null });
    assert.deepEqual(await missing(day(-4)), { dinner: null });
  });

  test("a stranger reads nothing", async () => {
    await plan(meal(day(-3)));
    assert.deepEqual(
      await as(STRANGER, "select * from missing_food($1, $1)", [day(-3)]),
      [],
    );
  });
});

describe("new targets", () => {
  const target = (kcal: number, protein: number, eater = adult) => ({
    eater_id: eater,
    kcal_min: kcal - 150,
    kcal_target: kcal,
    kcal_max: kcal + 150,
    protein_g: protein,
  });
  const set = (from: string, ...rows: Row[]) =>
    call("set_targets($1, $2)", from, JSON.stringify(rows));
  const versions = async () =>
    (
      await db.query<Row>(
        "select effective_from::text as d, kcal_target::int as k from eater_targets where eater_id = $1 order by 1",
        [adult],
      )
    ).rows.map(({ d, k }) => [d, k]);

  test("they apply from their date on; a past day keeps its numbers", async () => {
    const m = meal(day(-3));
    await plan(m);
    await eat(m, "elsewhere");
    await set(day(0), target(3000, 150));
    assert.deepEqual(await versions(), [
      ["2020-01-01", 2000],
      [day(0), 3000],
    ]);
    assert.deepEqual(await sources(day(-3)), { "(elsewhere)": 30 });
  });

  test("saving twice, and changing the mind before the date, leaves one version", async () => {
    await set(day(5), target(2500, 120));
    await set(day(5), target(2600, 120));
    await set(day(2), target(2700, 120));
    assert.deepEqual(await versions(), [
      ["2020-01-01", 2000],
      [day(2), 2700],
    ]);
  });

  test("a date in the past, an unknown person or an impossible number: nothing is written, for nobody", async () => {
    await assert.rejects(set(day(-1), target(2500, 120)));
    await assert.rejects(
      set(day(0), target(2500, 120), target(2500, 120, randomUUID())),
    );
    await assert.rejects(
      set(day(0), target(2500, 120), target(500, 120, teen)),
    );
    assert.deepEqual(await versions(), [["2020-01-01", 2000]]);
  });

  test("a big lunch at school follows the newest target, also after an earlier one was dropped", async () => {
    await call(
      "set_usual_meals($1, $2)",
      adult,
      JSON.stringify([{ weekday: 1, slot: "lunch", size: "big" }]),
    );
    await set(day(5), target(3000, 120));
    await set(day(2), target(2400, 120));
    const { rows } = await db.query<Row>(
      "select effective_from::text as d, (estimate->>'kcal')::int as k from usual_meals where eater_id = $1 and is_away order by 1",
      [adult],
    );
    // 35% of the day, times 1.5
    assert.deepEqual(rows, [
      { d: day(0), k: 1050 },
      { d: day(2), k: 1260 },
      { d: day(5), k: 1260 },
    ]);
  });
});
