import { randomUUID } from "node:crypto";
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fill } from "../tests/support/fill";
import { localStack, signIn as signInAs } from "../tests/support/local";

// Needs the real local stack: an in-process test database has only one connection.
const ROUNDS = 25; // one lucky pass proves little

/** Two adults of the household "phones", each on their own phone. */
const signIn = async (adult: 1 | 2) =>
  (await signInAs("phones", adult)).client as unknown as SupabaseClient;
type Phone = Awaited<ReturnType<typeof signIn>>;

const call = async (phone: Phone, name: string, args: object) =>
  (await phone.rpc(name, args).throwOnError()).data;

/** A dish that takes 100 g of one product per meal. */
async function addDish(phone: Phone, title: string, product: string) {
  const recipe = randomUUID();
  const ingredient = { product_id: product, grams: 100, unit: "g" };
  const main = { name: "Main", role: "protein", cooked_weight_g: 100 };
  await call(phone, "save_recipe", {
    p: {
      id: recipe,
      title,
      servings: 1,
      slots: ["dinner"],
      tags: [],
      steps: [{ title: null, text: "Cook.", minutes: null }],
      components: [{ ...main, ingredients: [ingredient] }],
    },
  });
  const { data } = await phone
    .from("component_nutrition")
    .select("recipe_component_id")
    .eq("recipe_id", recipe)
    .single()
    .throwOnError();
  return { recipe, title, component: data.recipe_component_id };
}
type Dish = Awaited<ReturnType<typeof addDish>>;

function mealOf(dish: Dish, id: string, date: string, eater: string) {
  return {
    id,
    date,
    slot: "dinner",
    status: "planned",
    recipe_id: dish.recipe,
    title: dish.title,
    eaters: [{ eater_id: eater }],
    components: [
      {
        recipe_component_id: dish.component,
        position: 0,
        name: "Main",
        role: "protein",
        batch_factor: 1,
        cooked_g: 100,
        kcal: 100,
        protein_g: 10,
        carbs_g: 10,
        fat_g: 2,
      },
    ],
    portions: [{ position: 0, eater_id: eater, grams: 100 }],
  };
}

let a: Phone;
let b: Phone;
let eater: string;
let chili: Dish;
let stew: Dish;
const product = randomUUID();

test.beforeAll(async () => {
  await fill("phones");
  a = await signIn(1);
  b = await signIn(2);
  const { data } = await a
    .from("eaters")
    .insert({ name: "Two phones" })
    .select("id")
    .single()
    .throwOnError();
  eater = data.id;
  await call(a, "save_product", {
    p: {
      id: product,
      name: `Two phones ${product}`,
      aisle: "other",
      food_group: "other",
      location: "fridge",
      nutrition_source: "missing",
      usable_fraction: 1,
      measures: [],
    },
  });
  chili = await addDish(a, "Two phones: chili", product);
  stew = await addDish(a, "Two phones: stew", product);
});

test.afterAll(async () => {
  const recipes = [chili.recipe, stew.recipe];
  await a.from("eaters").delete().eq("id", eater).throwOnError();
  await a
    .from("planned_meals")
    .delete()
    .in("recipe_id", recipes)
    .throwOnError();
  await a.from("recipes").delete().in("id", recipes).throwOnError();
  await a.from("products").delete().eq("id", product).throwOnError();
});

/** Plans chili with 1000 g in stock, lets both phones act at once, and reads what is left. */
async function round(
  day: number,
  act: (id: string, date: string) => Promise<unknown>[],
) {
  const id = randomUUID();
  // Far in the future: a meal takes nothing from food that was counted after it.
  const date = new Date(Date.UTC(2101, 0, day)).toISOString().slice(0, 10);
  const stock = { product_id: product, location: "fridge", is_rough: false };
  await call(a, "set_stock", { p: [{ ...stock, amount: 1000, unit: "g" }] });
  await call(a, "save_plan", { p_meals: [mealOf(chili, id, date, eater)] });
  const results = await Promise.all(act(id, date));
  const left = await a
    .from("stock_items")
    .select("amount")
    .eq("product_id", product)
    .single()
    .throwOnError();
  const eaten = await a
    .from("intake_meals")
    .select("title")
    .eq("eater_id", eater)
    .eq("date", date)
    .throwOnError();
  return {
    results,
    left: Number(left.data.amount),
    eaten: eaten.data.map((meal) => meal.title),
  };
}

test("both confirm the same meal at once: stock goes down once", async () => {
  for (let day = 1; day <= ROUNDS; day++) {
    const { results, left, eaten } = await round(day, (id, date) =>
      [a, b].map((phone) =>
        call(phone, "confirm_meal", {
          p_meal_id: id,
          p_expected: mealOf(chili, id, date, eater),
        }),
      ),
    );
    expect(results.sort()).toEqual(["already", "confirmed"]);
    expect(left).toBe(900);
    expect(eaten).toEqual([chili.title]);
  }
});

test("one confirms while the other replaces: only one of them wins", async () => {
  for (let day = 101; day <= 100 + ROUNDS; day++) {
    const { results, left, eaten } = await round(day, (id, date) => {
      const p_expected = mealOf(chili, id, date, eater);
      const p_meal = mealOf(stew, id, date, eater);
      const confirm = () =>
        call(a, "confirm_meal", { p_meal_id: id, p_expected });
      const replace = () => call(b, "replace_meal", { p_expected, p_meal });
      // Take turns going first, so that both orders happen.
      if (day % 2) return [confirm(), replace()];
      const replaced = replace();
      return [confirm(), replaced];
    });
    if (results[0] === "confirmed") {
      expect(results[1]).toBe("already_eaten");
      expect(left).toBe(900);
      expect(eaten).toEqual([chili.title]);
    } else {
      expect(results).toEqual(["changed_by_someone_else", "replaced"]);
      expect(left).toBe(1000);
      expect(eaten).toEqual([]);
    }
  }
});

test.describe("live updates", () => {
  const TABLES = [
    "intake_meals",
    "planned_meal_eaters",
    "planned_meals",
    "shopping_items",
    "shopping_lists",
    "shopping_visits",
    "stock_items",
  ];
  let topic: string;
  let store: string;
  let list: string;

  test.beforeAll(async () => {
    const { data } = await a.from("households").select("id").single();
    topic = `household:${data?.id}`;
    const { data: shops } = await a.from("stores").select("id").limit(1);
    store = shops?.[0]?.id ?? "";
    if (!store) {
      store = randomUUID();
      await a.from("stores").insert({ id: store, name: "Shop" }).throwOnError();
    }
    list = await call(a, "create_shopping_list", { p_dates: [] });
  });

  const visit = (phone: Phone, second: number) =>
    phone
      .from("shopping_visits")
      .upsert(
        {
          store_id: store,
          seen_at: new Date(Date.UTC(2100, 0, 1, 0, 0, second)).toISOString(),
        },
        { onConflict: "household_id,user_id" },
      )
      .throwOnError();

  /** Opens a channel and writes down everything that comes in. It also listens to the tables themselves, the way that needs no topic. */
  async function listen(
    client: SupabaseClient,
    name: string,
    isPrivate: boolean,
  ) {
    const heard: string[] = [];
    const joins: string[] = [];
    const channel = client.channel(name, { config: { private: isPrivate } });
    channel.on("broadcast", { event: "*" }, ({ event, payload }) =>
      heard.push(`${event} ${payload?.table}`),
    );
    if (name !== topic || !isPrivate)
      for (const table of TABLES)
        channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          (change) => heard.push(`${change.eventType} ${change.table}`),
        );
    // The server says when it listens to the tables, or that it will not. Before that, silence proves nothing.
    const answer = new Promise<string>((done) => {
      channel.on("system", {}, ({ status }) => done(status));
    });
    await new Promise<void>((done) => {
      channel.subscribe((status, error) => {
        joins.push(error ? `${status}: ${error.message}` : status);
        done();
      });
    });
    return { client, heard, joins, answer, channel };
  }

  test("only the household hears them, at every door", async () => {
    const { url, publishable } = localStack();
    const signedOut = async () =>
      createClient(url, publishable, {
        auth: { persistSession: false },
      }) as SupabaseClient;
    const as = (household: string, adult: 1 | 2) => async () => {
      const client = (await signInAs(household, adult))
        .client as unknown as SupabaseClient;
      await client.realtime.setAuth();
      return client;
    };
    const member = await listen(await as("phones", 2)(), topic, true);
    expect(member.joins).toEqual(["SUBSCRIBED"]);

    const ears = [];
    for (const [who, open] of [
      ["signed out", signedOut],
      ["in no household", as("nobody", 1)],
      ["neighbor", as("setup", 2)], // nothing changes in that household meanwhile
    ] as const) {
      const refused = await listen(await open(), topic, true);
      expect(refused.joins[0], who).toContain("CHANNEL_ERROR: Unauthorized");
      await refused.client.removeAllChannels();
      ears.push({ who, ...(await listen(await open(), topic, false)) });
      ears.push({ who, ...(await listen(await open(), "any", false)) });
      if (who !== "neighbor") continue;
      const client = await open();
      const { data } = await client.from("households").select("id").single();
      const own = await listen(client, `household:${data?.id}`, true);
      expect(own.joins).toEqual(["SUBSCRIBED"]);
      ears.push({ who, ...own });
    }
    for (const ear of ears) await ear.answer;

    // Every table, and every kind of change.
    const id = randomUUID();
    const date = "2101-12-01";
    const item = randomUUID();
    await call(a, "set_stock", {
      p: [{ product_id: product, location: "fridge", amount: 500, unit: "g" }],
    });
    const planned = mealOf(chili, id, date, eater);
    await call(a, "save_plan", { p_meals: [planned] });
    await call(a, "confirm_meal", { p_meal_id: id, p_expected: planned });
    await call(a, "add_shopping_item", { p_id: item, p_label: "Candles" });
    await call(a, "create_shopping_list", { p_dates: [date] });
    await visit(a, 0);
    await expect
      .poll(() => [...new Set(member.heard)].sort())
      .toEqual(TABLES.map((table) => `change ${table}`));
    member.heard.length = 0;
    await visit(a, 1);
    await a
      .from("shopping_visits")
      .delete()
      .eq("store_id", store)
      .throwOnError();
    await call(a, "remove_shopping_item", { p_item_id: item });
    await expect
      .poll(() => member.heard)
      .toEqual([
        "change shopping_visits",
        "change shopping_visits",
        "change shopping_items",
      ]);

    // Nobody can speak for the household either.
    for (const ear of ears)
      await ear.channel.send({
        type: "broadcast",
        event: "change",
        payload: { table: "false alarm" },
      });
    const stranger = await (await as("nobody", 1)()).auth.getSession();
    for (const token of [null, stranger.data.session?.access_token]) {
      const answer = await fetch(`${url}/realtime/v1/api/broadcast`, {
        method: "POST",
        headers: {
          apikey: publishable,
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: [
            { topic, event: "change", payload: { table: "x" }, private: true },
          ],
        }),
      });
      await answer.text();
    }
    await new Promise((done) => setTimeout(done, 2000));
    expect(member.heard).toHaveLength(3);
    for (const { who, heard, client } of ears) {
      const fromTheDatabase = heard.filter(
        (line) => !line.includes("false alarm"),
      );
      expect.soft(fromTheDatabase, who).toEqual([]);
      await client.removeAllChannels();
    }
    await member.client.removeAllChannels();
  });

  test("a member hears every change once: at first, after a lost connection, with a renewed session", async () => {
    const phones: Awaited<ReturnType<typeof listen>>[] = [];
    for (const phone of [await signIn(1), await signIn(2)]) {
      await phone.realtime.setAuth();
      phones.push(await listen(phone, topic, true));
    }
    const EACH = 24;
    /** Both phones take turns; both hear all of it. */
    async function round(from: number) {
      for (const phone of phones) phone.heard.length = 0;
      for (let i = 0; i < EACH; i++)
        await visit(phones[i % 2]?.client ?? a, from + i);
      for (const phone of phones)
        await expect
          .poll(() => phone.heard.length)
          .toBeGreaterThanOrEqual(EACH);
      await new Promise((done) => setTimeout(done, 500));
      for (const phone of phones)
        expect(phone.heard).toEqual(Array(EACH).fill("change shopping_visits"));
    }
    await round(0);

    for (const { client, joins } of phones) {
      joins.length = 0;
      await client.realtime.disconnect();
      client.realtime.connect();
      await expect
        .poll(() => joins.at(-1), { timeout: 20_000 })
        .toBe("SUBSCRIBED");
    }
    await round(EACH);

    for (const { client } of phones) {
      const before = (await client.auth.getSession()).data.session;
      const { data } = await client.auth.refreshSession();
      expect(data.session?.access_token).not.toBe(before?.access_token);
    }
    await round(2 * EACH);

    // Listening is all a member can do. Only the database speaks.
    for (const { channel, heard } of phones) {
      heard.length = 0;
      await channel.send({ type: "broadcast", event: "change", payload: {} });
    }
    await new Promise((done) => setTimeout(done, 1500));
    for (const { heard } of phones) expect(heard).toEqual([]);
    for (const { client } of phones) await client.removeAllChannels();
  });

  test("the app shows what the other phone does, also after its connection broke", async ({
    page,
    context,
  }) => {
    const { cookies } = await signInAs("phones", 2);
    await context.addCookies(
      cookies.map((cookie) => ({ ...cookie, url: "http://127.0.0.1:3000" })),
    );
    let socket: WebSocketRoute | undefined;
    const joined: unknown[][] = []; // [join_ref, ref, topic, event, payload]
    await page.routeWebSocket(/\/realtime\/v1\//, (route) => {
      socket = route;
      const server = route.connectToServer();
      server.onMessage((message) => {
        const text = String(message);
        if (text.includes(topic) && text.includes('"phx_reply"'))
          joined.push(JSON.parse(text));
        route.send(message);
      });
    });
    // Names of their own in every run: a line that an earlier run left behind would pass for a new one.
    const run = randomUUID().slice(0, 8);
    const line = (name: string) =>
      page.getByText(`${name} ${run}`, { exact: true });
    const added: string[] = [];
    const add = async (name: string) => {
      await expect(line(name)).toHaveCount(0);
      const id = randomUUID();
      added.push(id);
      await call(a, "add_shopping_item", {
        p_id: id,
        p_label: `${name} ${run}`,
      });
    };

    try {
      await page.goto("/shopping");
      await expect.poll(() => joined.length).toBe(1);
      await page.waitForTimeout(1000); // the first fetch after joining
      await add("First");
      await expect(line("First")).toBeVisible();

      await socket?.close();
      await add("Second");
      await expect(line("Second")).toBeVisible({ timeout: 20_000 });
      expect(joined).toHaveLength(2);
      await add("Third");
      await expect(line("Third")).toBeVisible();

      // The server closes the channel and leaves the connection open, for example when it could not check who is listening.
      const [ref, , channel] = joined[1] ?? [];
      socket?.send(JSON.stringify([ref, ref, channel, "phx_close", {}]));
      await add("Fourth");
      await expect(line("Fourth")).toBeVisible({ timeout: 20_000 });
      expect(joined).toHaveLength(3);
    } finally {
      for (const id of added)
        await call(a, "remove_shopping_item", { p_item_id: id });
    }
    await expect(line("Fourth")).toHaveCount(0);
  });

  test("a page that the server draws follows too", async ({
    page,
    context,
  }) => {
    const { cookies } = await signInAs("phones", 2);
    await context.addCookies(
      cookies.map((cookie) => ({ ...cookie, url: "http://127.0.0.1:3000" })),
    );
    const { data: who } = await a
      .from("eaters")
      .select("id")
      .eq("name", "Adult 2")
      .single()
      .throwOnError();
    const yesterday = new Date(Date.now() - 36 * 3_600_000); // over in every time zone
    const { data: meal } = await a
      .from("planned_meals")
      .select("date, planned_meal_eaters!inner(eater_id)")
      .eq("slot", "dinner")
      .eq("planned_meal_eaters.eater_id", who.id)
      .lte("date", yesterday.toISOString().slice(0, 10))
      .order("date", { ascending: false })
      .limit(1)
      .single()
      .throwOnError();
    // "21 meals, all as planned." or "21 meals: 20 as planned, 1 changed."
    const summary = page.getByText(/^\d+ meals[:,] /);

    await page.goto("/nutrition");
    const before = await summary.innerText();
    await page.waitForTimeout(1500); // the fetch after joining
    const { data: skipped } = await a
      .from("intake_meals")
      .insert({
        eater_id: who.id,
        date: meal.date,
        slot: "dinner",
        status: "skipped",
      })
      .select("id")
      .single()
      .throwOnError();
    try {
      await expect(summary).not.toHaveText(before);
    } finally {
      await a.from("intake_meals").delete().eq("id", skipped.id).throwOnError();
    }
    await expect(summary).toHaveText(before);
  });

  test.afterAll(async () => {
    await call(a, "close_shopping_list", { p_list_id: list });
  });
});
