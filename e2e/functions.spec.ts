// The real API of the local stack, without a browser: every database function is called once the way the app calls it, and nobody
// outside the household gets anything out of a function or a table. What the functions do is tested in tests/database.
// The lists of functions and tables come from the API itself, so a new one that is missing here fails the test.
import { expect, test } from "@playwright/test";
import { addDays, todayIn } from "../src/lib/dates";
import type { Json } from "../src/lib/supabase/database.types";
import { fill } from "../tests/support/fill";
import { type Client, localStack, signIn } from "../tests/support/local";

test.describe.configure({ mode: "serial" });

const { url, publishable } = localStack();
const today = todayIn("America/Los_Angeles");
const tomorrow = addDays(today, 1);

/** The calls that went out, as they went out: function -> body. Also those of fill.ts. */
const sent = new Map<string, string>();
const plainFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const name = /\/rest\/v1\/rpc\/(\w+)/.exec(
    input instanceof Request ? input.url : String(input),
  )?.[1];
  if (name) sent.set(name, typeof init?.body === "string" ? init.body : "{}");
  return plainFetch(input, init);
};

/** What the API offers, as only the secret key sees it. */
async function offered() {
  const answer = await plainFetch(`${url}/rest/v1/`, {
    headers: { apikey: process.env.LOCAL_SUPABASE_SECRET_KEY ?? "" },
  });
  const { paths }: { paths: Record<string, unknown> } = await answer.json();
  const names = Object.keys(paths).map((path) => path.slice(1));
  return {
    functions: names
      .filter((name) => name.startsWith("rpc/"))
      .map((name) => name.slice(4)),
    tables: names.filter((name) => name && !name.startsWith("rpc/")),
  };
}

/** One request with somebody's session, or with none. */
async function ask(
  token: string | null,
  path: string,
  method = "GET",
  body?: string,
) {
  const answer = await plainFetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: publishable,
      "content-type": "application/json",
      prefer: "return=representation",
      ...(token && { authorization: `Bearer ${token}` }),
    },
    ...(body !== undefined && { body }),
  });
  const text = await answer.text();
  const data: unknown = text ? JSON.parse(text) : null;
  return { status: answer.status, data };
}
const tokenOf = async (client: Client) =>
  (await client.auth.getSession()).data.session?.access_token ?? "";

let client: Client;
let member: string;
let householdId: string;
let functions: string[];
let tables: string[];

test.beforeAll(async () => {
  ({ functions, tables } = await offered());
  ({ client } = await signIn("functions", 1));
  // From nothing every time. The order follows who points to whom.
  for (const table of [
    "shopping_lists",
    "intake_meals",
    "planned_meals",
    "recipes",
    "imports",
    "stock_items",
    "products",
    "eaters",
    "stores",
  ] as const)
    await client.from(table).delete().not("id", "is", null).throwOnError();
  for (const [i, name] of ["Shop 1", "Shop 2"].entries())
    await client
      .from("stores")
      .insert({ name, position: i + 1 })
      .throwOnError();
  await fill("functions");
  member = await tokenOf(client);
  const { data } = await client
    .from("households")
    .select("id")
    .single()
    .throwOnError();
  householdId = data.id;
});

test("every function answers a member", async () => {
  test.setTimeout(60_000);
  const rows = <T>({ data }: { data: T[] | null }) => {
    const [first] = data ?? [];
    if (!first) throw new Error("Nothing to test with");
    return first;
  };
  const meals = async (date: string) =>
    (
      await client
        .from("planned_meals")
        .select("id, recipe_id, title, date, slot, status")
        .eq("date", date)
        .order("slot")
        .throwOnError()
    ).data;
  const { data: people } = await client
    .from("eaters")
    .select("id")
    .order("position")
    .throwOnError();
  const [adult1, adult2, teen] = people.map((person) => person.id);
  if (!adult1 || !adult2 || !teen) throw new Error("Nobody to test with");
  const { data: shops } = await client
    .from("stores")
    .select("id")
    .order("position")
    .throwOnError();
  const shopIds = shops.map((shop) => shop.id);
  const [breakfast, dinner, lunch] = await meals(tomorrow);
  const [, laterDinner] = await meals(addDays(today, 2));
  if (!breakfast || !dinner || !lunch || !laterDinner)
    throw new Error("No meals to test with");
  const guess = {
    name: "Normal meal",
    source: "size",
    kcal_low: 500,
    kcal: 700,
    kcal_high: 900,
    protein_low: 20,
    protein_g: 30,
    protein_high: 40,
    missing_count: 0,
  } satisfies Json;

  // People and settings
  const { data: linked } = await client
    .rpc("link_me", { p_eater_id: adult1 })
    .throwOnError();
  expect(linked).toBe("already");
  await client
    .rpc("order_stores", { p_ids: shopIds.toReversed() })
    .throwOnError();
  await client
    .rpc("set_usual_meals", {
      p_eater_id: teen,
      p: [{ weekday: 1, slot: "lunch", size: "small" }],
    })
    .throwOnError();
  await client
    .rpc("set_targets", {
      p_from: today,
      p: [
        {
          eater_id: adult1,
          kcal_min: 1800,
          kcal_target: 2000,
          kcal_max: 2200,
          protein_g: 100,
        },
      ],
    })
    .throwOnError();

  // Meals
  const { data: settled } = await client
    .rpc("settle_past_meals")
    .throwOnError();
  expect(typeof settled).toBe("number");
  const { data: slots } = await client
    .rpc("day_slots", { p_from: today, p_to: tomorrow })
    .throwOnError();
  expect(slots.length).toBeGreaterThan(0);
  const { data: totals } = await client
    .rpc("day_totals", { p_from: today, p_to: tomorrow })
    .throwOnError();
  expect(totals).toHaveLength(6);
  const { data: sources } = await client
    .rpc("protein_sources", { p_from: addDays(today, -3), p_to: today })
    .throwOnError();
  expect(sources.length).toBeGreaterThan(0);
  const { data: missing } = await client
    .rpc("missing_food", { p_from: addDays(today, -3), p_to: today })
    .throwOnError();
  expect(Array.isArray(missing)).toBe(true);
  const { data: pot } = await client
    .from("planned_components")
    .select("id, cooked_g")
    .eq("planned_meal_id", dinner.id)
    .order("position")
    .throwOnError();
  await client
    .rpc("weigh_component", {
      p_planned_component_id: rows({ data: pot }).id,
      p_cooked_g: 900,
      p_remember: false,
    })
    .throwOnError();
  await client
    .rpc("undo_weight", {
      p_planned_component_id: rows({ data: pot }).id,
      p_was: {
        cooked_g: rows({ data: pot }).cooked_g,
        is_weighed: false,
        remembered_g: null,
      },
    })
    .throwOnError();
  await client
    .rpc("refresh_planned_nutrition", {
      p_recipe_ids: [dinner.recipe_id ?? ""],
    })
    .throwOnError();
  const { data: forOne } = await client
    .rpc("cancel_for_eater", {
      p_meal_id: laterDinner.id,
      p_expected: laterDinner,
      p_eater_id: teen,
      p_estimate: guess,
    })
    .throwOnError();
  expect(forOne).toBe("cancelled");
  const { data: confirmed } = await client
    .rpc("confirm_meal", { p_meal_id: breakfast.id, p_expected: breakfast })
    .throwOnError();
  expect(confirmed).toBe("confirmed");
  const { data: taken } = await client
    .rpc("unconfirm_meal", { p_meal_id: breakfast.id })
    .throwOnError();
  expect(taken).toBe("planned");
  const { data: eaten } = await client
    .rpc("record_intake", {
      p_meal_id: lunch.id,
      p_expected: lunch,
      p_entries: [
        {
          eater_id: adult2,
          status: "skipped",
          title: null,
          note: null,
          items: [],
        },
      ],
    })
    .throwOnError();
  expect(eaten).toBe("recorded");
  // The way the app says it: one tap, one change.
  const { data: seen } = await client
    .from("planned_meals")
    .select("last_change")
    .eq("id", lunch.id)
    .single()
    .throwOnError();
  const { data: changed } = await client
    .rpc("change_meal", {
      p_id: crypto.randomUUID(),
      p_mine: [],
      p_seen: [],
      p_steps: [
        {
          do: "record",
          meal_id: lunch.id,
          expected: lunch,
          change: seen.last_change,
          was: null,
          entries: [
            {
              eater_id: teen,
              status: "skipped",
              title: null,
              note: null,
              items: [],
            },
          ],
        },
      ],
    })
    .throwOnError();
  expect(changed).toBe("saved");
  const [swap] = await meals(addDays(today, 3));
  if (!swap) throw new Error("No meal to replace");
  const soup = {
    id: swap.id,
    date: swap.date,
    slot: swap.slot,
    recipe_id: null,
    title: "Soup",
    leftover_of: null,
    is_pinned: false,
    extra_servings: 0,
    expected: null,
    eaters: people.map(({ id }) => ({
      eater_id: id,
      status: "eating",
      estimate: null,
    })),
    components: [],
    portions: [],
    boosters: [],
  } satisfies Json;
  const { data: replaced } = await client
    .rpc("replace_meal", { p_expected: swap, p_meal: soup })
    .throwOnError();
  expect(replaced).toBe("replaced");
  const expected = {
    recipe_id: null,
    title: "Soup",
    date: swap.date,
    slot: swap.slot,
    eating: people.map(({ id }) => id),
  };
  const { data: resized } = await client
    .rpc("resize_meals", { p_meals: [{ ...soup, expected }] })
    .throwOnError();
  expect(resized).toBe("saved");
  const { data: removed } = await client
    .rpc("remove_meals", {
      p_meals: [
        {
          id: swap.id,
          recipe_id: null,
          title: "Soup",
          date: swap.date,
          slot: swap.slot,
        },
      ],
    })
    .throwOnError();
  expect(removed).toBe("removed");

  // Shopping
  const { data: needs } = await client
    .rpc("home_check", { p_dates: [tomorrow] })
    .throwOnError();
  expect(needs.length).toBeGreaterThan(0);
  const { data: list } = await client
    .rpc("create_shopping_list", { p_dates: [tomorrow, addDays(today, 2)] })
    .throwOnError();
  await client.rpc("sync_shopping_list").throwOnError();
  const lines = async () =>
    (
      await client
        .from("shopping_items")
        .select("id, product_id")
        .eq("list_id", list)
        .is("checked_at", null)
        .not("product_id", "is", null)
        .order("id")
        .throwOnError()
    ).data;
  const { data: before } = await client
    .rpc("answer_check", {
      p_item_id: rows({ data: await lines() }).id,
      p_enough: true,
    })
    .throwOnError();
  expect(before).toMatchObject({ product_id: expect.any(String) });
  await client.rpc("undo_answer", { p: before }).throwOnError();
  const item = rows({ data: await lines() });
  await client
    .rpc("move_item", { p_item_id: item.id, p_store_id: shopIds[1] ?? "" })
    .throwOnError();
  await client
    .rpc("check_item", {
      p_item_id: item.id,
      p_checked: true,
      p_bought_g: 500,
      p_store_id: shopIds[0],
      p_at: new Date().toISOString(),
    })
    .throwOnError();
  await client
    .rpc("freeze_item", { p_item_id: item.id, p_freeze_g: 200 })
    .throwOnError();
  const napkins = crypto.randomUUID();
  const { data: added } = await client
    .rpc("add_shopping_item", { p_id: napkins, p_label: "Napkins" })
    .throwOnError();
  expect(added).toBe(napkins);
  await client
    .rpc("remove_shopping_item", { p_item_id: napkins })
    .throwOnError();
  await client.rpc("close_shopping_list", { p_list_id: list }).throwOnError();
  await client.rpc("reopen_shopping_list", { p_list_id: list }).throwOnError();

  // Food at home, recipes, imports
  const food = item.product_id ?? "";
  await client
    .rpc("set_food", { p_product_id: food, p: { is_staple: true } })
    .throwOnError();
  const { data: restored } = await client
    .rpc("restore_stock", {
      p_product_id: food,
      p_location: "fridge",
      p_set: { amount: 1, level: null },
      p_was: null,
    })
    .throwOnError();
  expect(typeof restored).toBe("boolean");
  const { data: better } = await client
    .rpc("set_product_nutrition", {
      p_product_id: food,
      p_source: "manual",
      p: { kcal: 100, protein_g: 10, carbs_g: 10, fat_g: 2, fiber_g: 1 },
      p_force: true,
    })
    .throwOnError();
  expect(better).toBe(true);
  await client
    .rpc("find_recipe_by_url", { p_url: "https://example.com/soup" })
    .throwOnError();
  const { data: started } = await client
    .from("imports")
    .insert({ kind: "recipe", status: "ready", draft: {}, source_text: "Soup" })
    .select("id")
    .single()
    .throwOnError();
  const { data: saved } = await client
    .rpc("save_import", {
      p_import_id: started.id,
      p: { products: [], nutrition: [], aliases: [], recipes: [], stock: [] },
    })
    .throwOnError();
  expect(saved).toBe(true);
  await client.rpc("claim_photo_cleanup").throwOnError();
  await client.rpc("photos_to_delete").throwOnError();
  await client.rpc("mark_photos_deleted").throwOnError();

  // One person's history
  const { data: copy } = await client
    .rpc("export_eater", { p_eater: adult1 })
    .throwOnError();
  expect(copy).toMatchObject({ person: { name: "Adult 1" } });
  const { data: gone } = await client
    .rpc("delete_eater_history", { p_eater: adult2, p_before: today })
    .throwOnError();
  expect(typeof gone).toBe("number");
  const { data: canceled } = await client
    .rpc("cancel_meal", { p_meal_id: dinner.id, p_expected: dinner })
    .throwOnError();
  expect(canceled).toBe("cancelled");

  expect([...sent.keys()].sort()).toEqual(functions.toSorted());

  // Rows for the tables that are still empty, for the last two tests.
  await client
    .rpc("confirm_meal", { p_meal_id: breakfast.id, p_expected: breakfast })
    .throwOnError();
  const recipe = breakfast.recipe_id ?? "";
  await client
    .from("recipe_ratings")
    .insert({ recipe_id: recipe, eater_id: adult1, rating: 1 })
    .throwOnError();
  await client
    .from("reactions")
    .insert({
      recipe_id: recipe,
      eater_id: adult1,
      reaction: "like",
      from_date: today,
      until_date: tomorrow,
    })
    .throwOnError();
  await client
    .from("product_aliases")
    .insert({ product_id: food, alias: "another name" })
    .throwOnError();
  await client
    .from("product_measures")
    .upsert({ product_id: food, unit: "cup", grams: 100, source: "measured" })
    .throwOnError();
});

/** Everything the household has, to see that nobody else changed it. */
async function everything() {
  const out: Record<string, unknown> = {};
  for (const table of tables) {
    const { status, data } = await ask(member, table);
    expect(status, table).toBe(200);
    out[table] = Array.isArray(data)
      ? data.map((row) => JSON.stringify(row)).sort()
      : data;
  }
  return out;
}

test("nobody else gets anything out of a function, or changes anything with one", async () => {
  test.setTimeout(60_000);
  expect(sent.size).toBe(functions.length); // the test before this one ran
  const calls = [...sent];
  const before = await everything();
  const stranger = await tokenOf((await signIn("nobody", 1)).client);
  const neighbor = await tokenOf((await signIn("household", 1)).client);
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-/;

  for (const [name, body] of calls) {
    const { status, data } = await ask(null, `rpc/${name}`, "POST", body);
    expect.soft(status, `${name}, signed out`).toBe(401);
    expect.soft(data, name).toMatchObject({ code: "42501" });
  }
  // An error, an answer that means "nothing there" or "done already", or the id that was sent.
  const nothing = [
    null,
    "",
    0,
    false,
    "[]",
    "not_found",
    "not_a_member",
    "changed_by_someone_else",
    "removed",
    "already_set_up",
  ];
  for (const [who, token, theirs] of [
    ["in no household", stranger, calls],
    // Calls without an id would only touch the neighbor's own household.
    ["neighbor", neighbor, calls.filter(([, body]) => uuid.test(body))],
  ] as const)
    for (const [name, body] of theirs) {
      const { status, data } = await ask(token, `rpc/${name}`, "POST", body);
      if (status >= 400) continue;
      if (typeof data === "string" && uuid.test(data) && body.includes(data))
        continue;
      expect
        .soft(
          nothing,
          `${name}, ${who}, answered ${JSON.stringify(data)?.slice(0, 200)}`,
        )
        .toContain(
          data !== null && typeof data === "object"
            ? JSON.stringify(data)
            : data,
        );
    }
  expect(await everything()).toEqual(before);
});

test("nobody else reads, adds, changes or deletes a row of any table", async () => {
  test.setTimeout(60_000);
  const before = await everything();
  const stranger = await tokenOf((await signIn("nobody", 1)).client);
  const neighbor = await tokenOf((await signIn("household", 1)).client);
  const empty: string[] = [];

  for (const table of tables) {
    const { data } = await ask(member, `${table}?limit=1`);
    const row: Record<string, unknown> | undefined = Array.isArray(data)
      ? data[0]
      : undefined;
    if (!row) empty.push(table);
    const [column = "household_id"] = Object.keys(row ?? {});

    const signedOut = await ask(null, table);
    expect.soft(signedOut.status, `${table}, signed out`).toBe(401);
    expect.soft(signedOut.data, table).toMatchObject({ code: "42501" });
    expect
      .soft((await ask(stranger, table)).data, `${table}, in no household`)
      .toEqual([]);
    if (row && "household_id" in row) {
      const theirs = `${table}?household_id=eq.${householdId}`;
      expect
        .soft((await ask(neighbor, theirs)).data, `${table}, neighbor`)
        .toEqual([]);
    }
    if (!row) continue;

    // A row of the household again, a change of its rows, and its rows gone. Only this household's: a broken rule must not empty the others.
    const all =
      "household_id" in row
        ? `${table}?household_id=eq.${householdId}`
        : `${table}?${column}=eq.${encodeURIComponent(String(row[column]))}`;
    const same = JSON.stringify({ [column]: row[column] });
    for (const [who, token] of [
      ["signed out", null],
      ["in no household", stranger],
      ["neighbor", neighbor],
    ] as const)
      for (const [path, method, body] of [
        [table, "POST", JSON.stringify(row)],
        [all, "PATCH", same],
        [all, "DELETE", undefined],
      ] as const) {
        const answer = await ask(token, path, method, body);
        const refused = answer.status >= 400;
        const nothing = Array.isArray(answer.data) && answer.data.length === 0;
        expect
          .soft(
            method === "POST" ? refused : refused || nothing,
            `${method} ${table}, ${who}: ${answer.status}`,
          )
          .toBe(true);
      }
  }
  expect(await everything()).toEqual(before);
  // A table without a row here is only half tested: fill it in the first test. Members cannot write generic foods.
  expect(empty.filter((table) => table !== "reference_foods")).toEqual([]);
});

test("without the secret key the API does not say what there is", async () => {
  const answer = await plainFetch(`${url}/rest/v1/`, {
    headers: { apikey: publishable },
  });
  const text = await answer.text();
  for (const name of [...functions, ...tables])
    expect.soft(text).not.toContain(`/${name}"`);
});
