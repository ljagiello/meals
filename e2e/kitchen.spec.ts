import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Aisle, Location, StockItemDraft } from "../src/domain/drafts";
import { productJson } from "../src/domain/rpc";
import { newFood } from "../src/features/imports/food-facts";
import { FoundItem } from "../src/features/imports/stored-draft";
import { addDays, todayIn } from "../src/lib/dates";
import { type Client, localStack, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

const test = signedInTest("kitchen");

/** The names of all foods these tests make, so a stopped run leaves nothing behind for the next one. */
const MADE = [
  "Loquat juice",
  "Loquat kefir",
  "Loquat parsley",
  "Smoked pike",
  "Baby sorrel",
  "Rabbit legs",
  "Salsify",
  "Red salsify",
  "Loquat jam",
  "Quarkling",
  "Emu eggs",
  "Odd cheese",
];

let db: Client;
test.beforeAll(async () => {
  db = (await signIn("kitchen")).client;
});
test.beforeEach(async () => {
  await db
    .from("shopping_lists")
    .delete()
    .neq("id", randomUUID())
    .throwOnError();
  await db
    .from("products")
    .delete()
    .or(MADE.map((name) => `name.ilike."${name}"`).join(","))
    .throwOnError();
  await db.from("imports").delete().neq("id", randomUUID()).throwOnError();
});

type Stock = {
  location?: Location;
  aisle?: Aisle;
  level?: "half" | "low";
  amount?: number;
  unit?: "g" | "piece" | "pack";
  /** Days since somebody saw it. */
  seen?: number;
};
/** Half a gallon a carton. */
const CARTON = 1892;
/** A food of its own for one test, so that tests do not depend on each other. */
async function food(
  name: string,
  stock: Stock | null = {},
  packG: number | null = null,
): Promise<string> {
  const id = randomUUID();
  const { location = "fridge", aisle, seen = 0, ...amount } = stock ?? {};
  await db
    .rpc("save_product", {
      p: productJson(newFood({ id, name, location, aisle, packG })),
    })
    .throwOnError();
  if (!stock) return id;
  await db
    .rpc("set_stock", { p: [{ product_id: id, location, ...amount }] })
    .throwOnError();
  if (seen > 0)
    await db
      .from("stock_items")
      .update({
        last_seen_at: new Date(Date.now() - seen * 864e5).toISOString(),
      })
      .eq("product_id", id)
      .throwOnError();
  return id;
}
const stockOf = async (productId: string) =>
  (
    await db
      .from("stock_items")
      .select("location, amount, level, at_least_g")
      .eq("product_id", productId)
      .throwOnError()
  ).data;

// ---- at home ------------------------------------------------------------------------------------------------------------

test("nobody counted: it says one usual pack. One tap says how much is left, Undo brings back exactly what was known", async ({
  page,
}) => {
  const id = await food("Loquat kefir", {}, CARTON);
  const guess = [
    { location: "fridge", amount: CARTON, level: null, at_least_g: CARTON / 2 },
  ];
  expect(await stockOf(id)).toEqual(guess);
  await page.goto("/home");
  const row = page.getByRole("button", { name: "Loquat kefir" });
  await expect(row).toHaveText("½ galLoquat kefir");
  await checkLook(page);

  await row.click();
  const sheet = page.getByRole("dialog", { name: "Loquat kefir" });
  await expect(sheet.getByRole("radio")).toHaveText([
    "1 gal",
    "½ gal",
    "¼ gal",
    "Almost none",
    "Gone",
  ]);
  await expect(sheet.getByRole("radio", { checked: true })).toHaveText("½ gal");
  await checkLook(page);
  await sheet.getByRole("radio", { name: "¼ gal" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Loquat kefir: ¼ gal")).toBeVisible();
  await expect(row).toHaveText("¼ galLoquat kefir");
  await expect
    .poll(() => stockOf(id))
    .toEqual([
      {
        location: "fridge",
        amount: CARTON / 2,
        level: null,
        at_least_g: null,
      },
    ]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveText("½ galLoquat kefir");
  await expect.poll(() => stockOf(id)).toEqual(guess);

  await row.click();
  await sheet.getByRole("radio", { name: "Gone" }).click();
  await expect(row).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveText("½ galLoquat kefir");
  await expect.poll(() => stockOf(id)).toEqual(guess);
});

test("nobody knows a pack: the row asks how much, and any amount can be typed", async ({
  page,
}) => {
  const id = await food("Rabbit legs", { aisle: "meat_fish" });
  await page.goto("/home");
  const row = page.getByRole("button", { name: "Rabbit legs" });
  await expect(row).toHaveText("Rabbit legsHow much?");
  await checkLook(page);
  await row.click();
  const sheet = page.getByRole("dialog", { name: "Rabbit legs" });
  await expect(sheet.getByRole("radio")).toHaveText([
    "3 lb",
    "2 lb",
    "1 lb",
    "8 oz",
    "Gone",
  ]);
  await expect(sheet.getByRole("radio", { checked: true })).toHaveCount(0);

  const other = sheet.getByRole("textbox", { name: "Another amount" });
  await other.fill("some");
  await page.keyboard.press("Enter");
  await expect(page.getByText('Type it like "3 lb".')).toBeVisible();
  await expect(sheet).toBeVisible();
  expect(await stockOf(id)).toMatchObject([{ amount: null }]);

  await other.fill("1.5 lb");
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(row).toHaveText("1.5 lbRabbit legs");
  await expect.poll(() => stockOf(id)).toMatchObject([{ amount: 680.4 }]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveText("Rabbit legsHow much?");
  await expect
    .poll(() => stockOf(id))
    .toMatchObject([{ amount: null, at_least_g: null }]);
});

test("one what? A bunch of herbs has a word for it, on the list and on its own page", async ({
  page,
}) => {
  const id = randomUUID();
  const name = "Loquat parsley";
  await db
    .rpc("save_product", {
      p: productJson({
        ...newFood({ id, name, aisle: "produce", packG: 60 }),
        pieceG: 60,
      }),
    })
    .throwOnError();
  await db
    .rpc("set_stock", { p: [{ product_id: id, location: "fridge" }] })
    .throwOnError();
  await page.goto("/home");
  const row = page.getByRole("button", { name: /loquat parsley/i });
  await expect(row).toHaveText("1 bunchLoquat parsley");
  await row.click();
  await page.getByRole("radio", { name: "2 bunches" }).click();
  await expect(page.getByText("Loquat parsley: 2 bunches")).toBeVisible();
  await expect(row).toHaveText("2bunches of loquat parsley");
  await expect.poll(() => stockOf(id)).toMatchObject([{ amount: 120 }]);
  await page.goto(`/home/${id}`);
  await expect(
    page.getByRole("button", { name: /in the fridge/ }),
  ).toContainText("2bunches in the fridge");
  await checkLook(page);
});

test("no row moves while the sheet is open", async ({ page }) => {
  const [first, second] = [
    await food("Loquat jam", { amount: 300, unit: "g" }),
    await food("Loquat kefir", {}, CARTON),
  ];
  expect(second).not.toBe(first);
  await page.goto("/home");
  // The sheet hides the page behind it from the roles.
  const behind = (name: string) => page.locator(".row", { hasText: name });
  await expect(behind("Loquat jam")).toBeVisible();
  await behind("Loquat kefir").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const before = await behind("Loquat kefir").boundingBox();

  const read = page.waitForResponse(
    (response) =>
      response.url().includes("/rest/v1/stock_items?") && response.ok(),
  );
  await db
    .rpc("set_stock", {
      p: [{ product_id: first, location: "fridge", amount: 0, unit: "g" }],
    })
    .throwOnError();
  await read;
  await page.waitForTimeout(500);
  await expect(behind("Loquat jam")).toBeAttached();
  expect(await behind("Loquat kefir").boundingBox()).toEqual(before);

  await page.keyboard.press("Escape");
  await expect(behind("Loquat jam")).toHaveCount(0);
});

test("a failed write says so, and the row shows the truth again", async ({
  page,
}) => {
  const id = await food("Loquat kefir", { level: "half" });
  await page.goto("/home");
  const row = page.getByRole("button", { name: "Loquat kefir" });
  await expect(row).toHaveText("½ packLoquat kefir");
  await page.route("**/rpc/set_stock", (route) =>
    route.fulfill({ status: 400, json: { code: "P0001", message: "refused" } }),
  );
  await row.click();
  await page.getByRole("radio", { name: "Gone" }).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  await expect(row).toHaveText("½ packLoquat kefir");
  expect(await stockOf(id)).toMatchObject([{ level: "half" }]);
});

test("the other phone sees at once that something is gone, and Undo does not overwrite it", async ({
  page,
  secondPhone,
}) => {
  const id = await food("Loquat kefir");
  await Promise.all([page.goto("/home"), secondPhone.goto("/home")]);
  const [mine, theirs] = [page, secondPhone].map((phone) =>
    phone.getByRole("button", { name: "Loquat kefir" }),
  );
  if (!mine || !theirs) throw new Error("two phones");
  await expect(theirs).toBeVisible();
  await mine.click();
  await page.getByRole("radio", { name: "Almost none" }).click();
  await expect(theirs).toHaveText("lowLoquat kefir");
  await theirs.click();
  await secondPhone.getByRole("radio", { name: "Gone" }).click();
  await expect(mine).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByText("This food was just changed on the other phone."),
  ).toBeVisible();
  await expect(mine).toBeHidden();
  expect(await stockOf(id)).toMatchObject([{ amount: 0 }]);
});

test("Gone on one phone is gone on the other within seconds, and Undo brings back the same amount there", async ({
  page,
  secondPhone,
}) => {
  const id = await food("Loquat kefir", {}, CARTON);
  // The page also refetches for other reasons, so the message about this change is what counts.
  const heard: string[] = [];
  secondPhone.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => heard.push(String(payload))),
  );
  const listens = () =>
    heard.some((text) =>
      /"realtime:household:[^"]+","phx_reply",{"status":"ok"/.test(text),
    );
  const changes = () =>
    heard.filter((text) => /"table": ?"stock_items"/.test(text)).length;
  await Promise.all([page.goto("/home"), secondPhone.goto("/home")]);
  const mine = page.getByRole("button", { name: "Loquat kefir" });
  const theirs = secondPhone.getByRole("button", { name: "Loquat kefir" });
  await expect(theirs).toBeVisible();
  await expect.poll(listens, { timeout: 15_000 }).toBe(true);
  expect(changes()).toBe(0);

  await mine.click();
  await page.getByRole("radio", { name: "Gone" }).click();
  await expect(theirs).toBeHidden({ timeout: 5000 });
  await expect.poll(changes).toBe(1);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(theirs).toBeVisible({ timeout: 5000 });
  await expect(theirs).toHaveText("½ galLoquat kefir");
  await expect(mine).toHaveText("½ galLoquat kefir");
  await expect.poll(changes).toBe(2);
  expect(await stockOf(id)).toEqual([
    { location: "fridge", amount: CARTON, level: null, at_least_g: CARTON / 2 },
  ]);
});

test("Use soon: bought but not needed, then the oldest; Still there? for food nobody saw for a week", async ({
  page,
}) => {
  const pound = 454;
  const rabbit = await food("Rabbit legs", { aisle: "meat_fish" }, pound);
  await food("Smoked pike", { aisle: "meat_fish", seen: 4 }, pound);
  await food("Baby sorrel", { aisle: "produce", seen: 9 }, pound);
  await food("Loquat jam", { seen: 70, location: "cupboard" }, pound);
  const { data: own } = await db
    .from("households")
    .select("timezone")
    .single()
    .throwOnError();
  const today = todayIn(own.timezone);
  const list = await db
    .rpc("create_shopping_list", { p_dates: [addDays(today, 1)] })
    .throwOnError();
  await db
    .from("shopping_items")
    .insert({
      list_id: list.data,
      source: "plan",
      product_id: rabbit,
      label: "Rabbit legs",
      checked_at: new Date().toISOString(),
      bought_g: 500,
      need_g: 500,
    })
    .throwOnError();

  await page.goto("/home");
  const soon = page.getByRole("region", { name: "Use soon" });
  // The sample may have food to use soon, too. Only the order of ours counts.
  const ours = /Rabbit legs|Baby sorrel|Smoked pike/;
  await expect(soon.getByRole("button").filter({ hasText: ours })).toHaveText([
    "1 lbRabbit legsnot needed now",
    "1 lbBaby sorrelStill there?",
    "1 lbSmoked pikeseen 4 days ago",
  ]);
  await expect(
    page.getByRole("region", { name: "Cupboard" }).getByRole("button", {
      name: "Loquat jam",
    }),
  ).toHaveText("16 ozLoquat jamStill there?");
  await expect(page.getByRole("button", { name: "Rabbit legs" })).toHaveCount(
    1,
  );
  await checkLook(page);

  await soon.getByRole("button", { name: "Baby sorrel" }).click();
  await page.getByRole("radio", { name: "1 lb", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Fridge" })
      .getByRole("button", { name: "Baby sorrel" }),
  ).toHaveText("1 lbBaby sorrel");
});

// ---- typing food in -------------------------------------------------------------------------------------------------------

test("adds a saved food by name, and Undo takes it out again", async ({
  page,
}) => {
  const id = await food("Loquat juice", null, CARTON);
  await page.goto("/home");
  await page.getByRole("textbox", { name: "Add food" }).fill("loquat juice");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Loquat juice, in the fridge")).toBeVisible();
  await expect(page.getByRole("button", { name: "Loquat juice" })).toHaveText(
    "½ galLoquat juice",
  );
  await expect
    .poll(() => stockOf(id))
    .toMatchObject([{ location: "fridge", amount: CARTON }]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Loquat juice" })).toBeHidden();
  await expect.poll(() => stockOf(id)).toEqual([]);
});

test("a food typed in before the saved ones are loaded is not made twice", async ({
  page,
}) => {
  const id = await food("Loquat juice", null);
  await food("Loquat jam");
  let release = () => {};
  const loaded = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/rest/v1/products?*", async (route) => {
    await loaded;
    await route.continue();
  });
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "Loquat jam" })).toBeVisible();
  await page.getByRole("textbox", { name: "Add food" }).fill("loquat juice");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  release();
  await expect(page.getByText("Loquat juice, in the fridge")).toBeVisible();
  await expect.poll(() => stockOf(id)).toMatchObject([{ location: "fridge" }]);
});

test("Undo never removes food that was at home before, also when it was typed in too early", async ({
  page,
}) => {
  const id = await food("Loquat juice");
  let release = () => {};
  const loaded = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/rest/v1/stock_items?*", async (route) => {
    await loaded;
    await route.continue();
  });
  const asked = page.waitForRequest("**/rest/v1/stock_items?*");
  await page.goto("/home");
  await asked;
  await page.getByRole("textbox", { name: "Add food" }).fill("loquat juice");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  release();
  await expect(page.getByText("Loquat juice, in the fridge")).toBeVisible();
  const undone = page.waitForResponse("**/rpc/restore_stock");
  await page.getByRole("button", { name: "Undo" }).click();
  await undone;
  expect(await stockOf(id)).toMatchObject([{ location: "fridge" }]);
  await expect(
    page.getByRole("button", { name: "Loquat juice" }),
  ).toBeVisible();
});

test("offers similar foods, or makes a new one in the place that is tapped", async ({
  page,
}) => {
  await food("Salsify", null);
  await page.goto("/home");
  await page.getByRole("textbox", { name: "Add food" }).fill("red salsify");
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Red salsify" });
  await expect(
    sheet.getByRole("button", { name: "Salsify", exact: true }),
  ).toBeVisible();
  await checkLook(page);
  await sheet.getByRole("button", { name: "In the freezer" }).click();
  await expect(
    page
      .getByRole("region", { name: "Freezer" })
      .getByRole("button", { name: "Red salsify" }),
  ).toBeVisible();
  const made = () =>
    db
      .from("products")
      .select("nutrition_source, stock_items(location)")
      .eq("name", "Red salsify")
      .throwOnError();
  await expect
    .poll(async () => (await made()).data)
    .toEqual([
      { nutrition_source: "missing", stock_items: [{ location: "freezer" }] },
    ]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await made()).data).toEqual([]);
});

test("when the first load fails, the page says so and tries again", async ({
  page,
}) => {
  const id = await food("Salsify");
  const refuse = (route: import("@playwright/test").Route) =>
    route.fulfill({ status: 500, json: { message: "down" } });
  for (const path of ["/home", `/home/${id}`]) {
    await page.route("**/rest/v1/stock_items*", refuse);
    await page.goto(path);
    await expect(page.getByText("No connection")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("No food here yet.")).toBeHidden();
    await checkLook(page);
    await page.unroute("**/rest/v1/stock_items*", refuse);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("No connection")).toBeHidden();
    await expect(page.getByText("Salsify").first()).toBeVisible();
  }
});

test("an empty kitchen has one line and its button", async ({ page }) => {
  // Every sample household may have food by now, so the answer is empty here.
  await page.route("**/rest/v1/stock_*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/home");
  await expect(page.getByText("No food here yet.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Photograph food" }),
  ).toBeVisible();
  await checkLook(page);
});

// ---- one food --------------------------------------------------------------------------------------------------------------

test("one food: name, usual shop, usual place, Always keep, how much", async ({
  page,
}) => {
  const id = await food("Salsify", { level: "half" });
  await page.goto("/home");
  await page.getByRole("button", { name: "Salsify" }).click();
  await page.getByRole("link", { name: "About this food" }).click();
  await expect(page.getByRole("heading", { name: "Salsify" })).toBeVisible();
  await expect(page.getByText("In the fridge")).toBeVisible();
  await expect(page.getByText("seen today")).toBeVisible();
  await checkLook(page);

  await page.getByText("No usual shop").click();
  await checkLook(page);
  await page.getByRole("radio", { name: "Costco" }).click();
  await expect(page.getByRole("button", { name: "Costco" })).toBeVisible();

  await page.getByRole("button", { name: "Fridge usual place" }).click();
  await checkLook(page);
  await page.getByRole("radio", { name: "Freezer" }).click();
  await expect(page.getByText("In the freezer")).toBeVisible();

  await page.getByRole("checkbox", { name: "Always keep" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Always keep" }),
  ).toBeChecked();

  await page.getByRole("button", { name: "Rename" }).click();
  await checkLook(page);
  await page.getByRole("textbox", { name: "Name" }).fill("Red salsify");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Red salsify" }),
  ).toBeVisible();

  await expect
    .poll(
      async () =>
        (
          await db
            .from("products")
            .select(
              "name, location, is_staple, stock_items(location, level), product_stores(stores(name)), product_aliases(alias)",
            )
            .eq("id", id)
            .throwOnError()
        ).data[0],
    )
    .toEqual({
      name: "Red salsify",
      location: "freezer",
      is_staple: true,
      stock_items: [{ location: "freezer", level: "half" }],
      product_stores: [{ stores: { name: "Costco" } }],
      product_aliases: [{ alias: "salsify" }],
    });

  // Back on the list the sheet is closed, and the new name is there.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: "Red salsify" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a food cannot take the name of another one", async ({ page }) => {
  await food("Salsify");
  const id = await food("Red salsify");
  await page.goto(`/home/${id}`);
  await page.getByRole("button", { name: "Rename" }).click();
  const field = page.getByRole("textbox", { name: "Name" });
  await field.fill(" salsify ");
  await page.keyboard.press("Enter");
  await expect(page.getByText("You already have Salsify.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Red salsify" }),
  ).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(field).toHaveValue("Red salsify");
  expect(await savedAs("Red salsify")).toMatchObject([
    { name: "Red salsify", product_aliases: [] },
  ]);
});

test("only a real rename to a food in use is refused", async () => {
  const id = await food("Red salsify", null);
  const other = await food("Salsify", null);
  const rename = async (productId: string, name: string) => {
    const { error } = await db.rpc("set_food", {
      p_product_id: productId,
      p: { name },
    });
    return error && [error.code, error.message, error.details];
  };
  const taken = ["23505", "name taken", "Salsify"];
  expect(await rename(id, "SALSIFY")).toEqual(taken);
  expect(await rename(id, "  salsify ")).toEqual(taken);
  // Its own name in other letters is no new name.
  expect(await rename(id, "red Salsify")).toBeNull();
  expect(await rename(id, "Red salsify")).toBeNull();
  // An import may bring a second food with the same name. It can still be changed, and get a name of its own.
  const twin = await food("Salsify", null);
  expect(await rename(twin, "salsify")).toBeNull();
  expect(await rename(twin, "Loquat jam")).toBeNull();
  // Food that is archived does not keep its name.
  await db
    .from("products")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", other)
    .throwOnError();
  expect(await rename(id, "Salsify")).toBeNull();
});

test("Always keep on food that is gone does not bring it back", async ({
  page,
}) => {
  const id = await food("Salsify", { amount: 0, unit: "g" });
  await page.goto(`/home/${id}`);
  await expect(page.getByText("Not at home")).toBeVisible();
  await page.getByRole("checkbox", { name: "Always keep" }).click();
  await expect
    .poll(
      async () =>
        (await db.from("products").select("is_staple").eq("id", id).single())
          .data,
    )
    .toEqual({ is_staple: true });
  expect(await stockOf(id)).toMatchObject([{ amount: 0 }]);
  await expect(page.getByText("Not at home")).toBeVisible();
});

test("a food that does not exist says so", async ({ page }) => {
  for (const id of ["nonsense", randomUUID()]) {
    await page.goto(`/home/${id}`);
    await expect(page.getByText("This food is no longer here.")).toBeVisible();
    await checkLook(page);
  }
});

// ---- photos ---------------------------------------------------------------------------------------------------------------

/** What a camera writes beside the picture: its name, "turn me by 90 degrees" and a position (made up, in the ocean). */
function cameraData(): Buffer {
  const text = (value: string) => Buffer.from(`${value}\0`, "latin1");
  const short = (n: number) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(n);
    return b;
  };
  const long = (...all: number[]) =>
    Buffer.concat(
      all.map((n) => {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(n);
        return b;
      }),
    );
  const four = (b: Buffer) =>
    Buffer.concat([b, Buffer.alloc(4)]).subarray(0, 4);
  const entry = (tag: number, type: number, count: number, value: Buffer) =>
    Buffer.concat([short(tag), short(type), long(count), four(value)]);
  const make = text("TestCamera");
  const [ASCII, SHORT, LONG, RATIONAL] = [2, 3, 4, 5];
  const makeAt = 8 + 2 + 3 * 12 + 4;
  const gpsAt = makeAt + make.length + (make.length % 2);
  const degreesAt = gpsAt + 2 + 4 * 12 + 4;
  const tiff = Buffer.concat([
    Buffer.from("II*\0", "latin1"),
    long(8),
    short(3),
    entry(0x010f, ASCII, make.length, long(makeAt)),
    entry(0x0112, SHORT, 1, short(6)),
    entry(0x8825, LONG, 1, long(gpsAt)),
    long(0),
    make,
    Buffer.alloc(make.length % 2),
    short(4),
    entry(1, ASCII, 2, text("N")),
    entry(2, RATIONAL, 3, long(degreesAt)),
    entry(3, ASCII, 2, text("E")),
    entry(4, RATIONAL, 3, long(degreesAt + 24)),
    long(0),
    long(1, 1, 2, 1, 3, 1),
    long(4, 1, 5, 1, 6, 1),
  ]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** Everything a JPEG says beside its pixels. */
function inspect(jpeg: Buffer) {
  const segments: string[] = [];
  let size = { width: 0, height: 0 };
  let at = 2;
  while (at < jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1] ?? 0;
    const length = jpeg.readUInt16BE(at + 2);
    const body = jpeg.subarray(at + 4, at + 2 + length);
    if (marker >= 0xe0 && marker <= 0xef)
      segments.push(`APP${marker - 0xe0} ${body.toString("latin1", 0, 4)}`);
    if (marker === 0xfe) segments.push("COMMENT");
    if (marker === 0xc0 || marker === 0xc2)
      size = { width: body.readUInt16BE(3), height: body.readUInt16BE(1) };
    if (marker === 0xda) break;
    at += 2 + length;
  }
  const hasCameraName = jpeg.includes("TestCamera");
  const hasExif = segments.some((name) => name.startsWith("APP1 "));
  return { segments, size, hasCameraName, hasExif };
}

/** A photo as a phone takes it: 3000 x 2000 pixels that have to be turned, with camera data and a position. */
async function photo(page: import("@playwright/test").Page): Promise<Buffer> {
  const plain = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "red"; // the left side, which is the top once it is turned
    context.fillRect(0, 0, 1500, 2000);
    context.fillStyle = "blue";
    context.fillRect(1500, 0, 1500, 2000);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1] ?? "";
  });
  const jpeg = Buffer.from(plain, "base64");
  return Buffer.concat([jpeg.subarray(0, 2), cameraData(), jpeg.subarray(2)]);
}
const asFile = (buffer: Buffer, name = "photo.jpg") => ({
  name,
  mimeType: "image/jpeg",
  buffer,
});
const keptIds = (page: import("@playwright/test").Page): Promise<string[]> =>
  page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("food-photos") ?? "[]").map(
      (kept: { id: string }) => kept.id,
    ),
  );
const CAMERA = 'label:has-text("photo") input[capture]';

test("a stored photo has no camera data and no position, and only the household can read it", async ({
  page,
}) => {
  await page.goto("/home");
  await page.getByRole("link", { name: "Photograph food" }).click();
  await expect(
    page.getByText("No people, letters or medicine in the picture."),
  ).toBeVisible();
  await checkLook(page);
  const original = await photo(page);
  // The checker finds what is there. Otherwise the test below could not fail.
  expect(inspect(original)).toMatchObject({
    hasExif: true,
    hasCameraName: true,
    size: { width: 3000, height: 2000 },
  });

  await page.setInputFiles(CAMERA, asFile(original));
  await expect(page.getByRole("button", { name: "Photo 1" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Read 1 photo" }),
  ).toBeVisible();
  const [id] = await keptIds(page);
  const bucket = db.storage.from("imports");
  const stored = async (size: string) => {
    const { data, error } = await bucket.download(`${id}/${size}.jpg`);
    if (error) throw error;
    return Buffer.from(await data.arrayBuffer());
  };
  const full = await stored("full");
  const thumb = await stored("thumb");
  for (const jpeg of [full, thumb]) {
    expect(inspect(jpeg)).toMatchObject({
      hasExif: false,
      hasCameraName: false,
    });
    expect(jpeg.includes("Exif")).toBe(false);
  }
  // Turned upright and made smaller.
  expect(inspect(full).size).toEqual({ width: 1333, height: 2000 });
  expect(inspect(thumb).size).toEqual({ width: 320, height: 480 });
  const top = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    context?.drawImage(image, 160, 10, 1, 1, 0, 0, 1, 1);
    return [...(context?.getImageData(0, 0, 1, 1).data ?? [])];
  }, thumb.toString("base64"));
  expect(top[0]).toBeGreaterThan(200); // red
  expect(top[2]).toBeLessThan(60);

  // Who can read it.
  const { url, publishable } = localStack();
  const visitor = createClient(url, publishable);
  const outsider = (await signIn("nobody")).client;
  const path = `${id}/full.jpg`;
  for (const client of [visitor, outsider]) {
    const files = client.storage.from("imports");
    expect((await files.download(path)).error).not.toBeNull();
    expect((await files.createSignedUrl(path, 60)).error).not.toBeNull();
    expect((await files.list(id)).data ?? []).toEqual([]);
    const upload = await files.upload(`${randomUUID()}/full.jpg`, thumb, {
      contentType: "image/jpeg",
    });
    expect(upload.error).not.toBeNull();
  }
  const open = await fetch(`${url}/storage/v1/object/public/imports/${path}`);
  expect(open.ok).toBe(false);

  await page.getByRole("button", { name: "Photo 1" }).click();
  await checkLook(page);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: "Photo 1" })).toBeHidden();
  await expect.poll(async () => (await bucket.list(id)).data).toEqual([]);
});

test("photos in a row: a failed one is sent again alone, the others survive a reload, reading starts once", async ({
  page,
}) => {
  await page.goto("/home/photos");
  const file = asFile(await photo(page));
  const button = page.locator("label.main:visible");
  await expect(button).toBeVisible();
  const place = await button.boundingBox();
  await page.setInputFiles(CAMERA, file);
  await expect(
    page.getByRole("button", { name: "Read 1 photo" }),
  ).toBeVisible();
  // "Read 1 photo" is there while the photo is still on its way.
  await expect.poll(() => keptIds(page)).toHaveLength(1);
  await expect(button).toHaveText("Next photo");
  expect(await button.boundingBox()).toEqual(place);

  await page.route("**/storage/v1/object/imports/**", (route) => route.abort());
  await page.setInputFiles(CAMERA, file);
  const failed = page.getByRole("button", { name: /Photo 2.*Try again/ });
  await expect(failed).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: "Read 1 photo" }),
  ).toBeVisible();
  await checkLook(page);
  await page.unroute("**/storage/v1/object/imports/**");
  await failed.click();
  await expect(
    page.getByRole("button", { name: "Read 2 photos" }),
  ).toBeVisible();
  await expect.poll(() => keptIds(page)).toHaveLength(2);

  await page.reload();
  const read = page.getByRole("button", { name: "Read 2 photos" });
  await expect(read).toBeVisible();

  // The server takes the photos, but its answer gets lost: the second tap opens that import and starts nothing.
  const ids = await keptIds(page);
  let started = 0;
  const importId = randomUUID();
  await page.route("**/api/imports", async (route) => {
    started++;
    await db
      .from("imports")
      .insert({ id: importId, kind: "stock", photo_ids: ids })
      .throwOnError();
    await route.abort();
  });
  await read.click();
  await expect(page.getByText("Nothing was sent.")).toBeVisible();
  await read.click();
  await page.waitForURL(`**/imports/${importId}`);
  expect(started).toBe(1);
  await page.goto("/home/photos");
  await expect(page.getByText("Take a photo")).toBeVisible();
  expect(await keptIds(page)).toEqual([]);
  await db.from("imports").delete().eq("id", importId).throwOnError();
});

test("a photo taken before a slow phone has loaded the page is not lost", async ({
  page,
}) => {
  await page.goto("/home/photos");
  const file = asFile(await photo(page));
  let release = () => {};
  const loaded = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await loaded;
    await route.continue();
  });
  await page.goto("/home/photos", { waitUntil: "commit" });
  await page.setInputFiles(CAMERA, file);
  await page.waitForTimeout(300);
  // Nothing listens yet: the photo still waits in its button. Otherwise this test would prove nothing.
  expect(
    await page
      .locator(CAMERA)
      .evaluate((input: HTMLInputElement) => input.files?.length),
  ).toBe(1);
  release();
  await expect(page.getByRole("button", { name: "Read 1 photo" })).toBeVisible({
    timeout: 15_000,
  });
  await expect.poll(() => keptIds(page)).toHaveLength(1);
});

test("ten photos at once are opened one by one, and an eleventh is left out", async ({
  page,
}) => {
  await page.goto("/home/photos");
  const file = asFile(await photo(page));
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    let open = 0;
    HTMLImageElement.prototype.decode = async function () {
      if (!this.src.startsWith("blob:")) return decode.call(this);
      open++;
      const most = Number(document.body.dataset.most ?? 0);
      document.body.dataset.most = String(Math.max(most, open));
      await decode.call(this);
      setTimeout(() => open--, 0);
    };
  });
  await page.setInputFiles(
    'label:has-text("Choose from your photos") input',
    Array.from({ length: 11 }, () => file),
  );
  await expect(page.getByText("10 photos at most.")).toBeVisible();
  await expect.poll(() => keptIds(page), { timeout: 30_000 }).toHaveLength(10);
  await expect(page.locator("body")).toHaveAttribute("data-most", "1");
  await expect(
    page.getByRole("button", { name: "Read 10 photos" }),
  ).toBeVisible();
  await expect(page.getByText("Next photo")).toBeHidden();
  await checkLook(page);
});

// ---- the review of the photos ---------------------------------------------------------------------------------------------

/** Where the review is shown. */
const reviewOf = (importId: string) => `/imports/${importId}`;

const SEEN: StockItemDraft = {
  photoNumbers: [1],
  name: "",
  brand: null,
  packaged: true,
  aisle: "dairy_eggs",
  location: "fridge",
  count: null,
  countOf: "pack",
  level: "unknown",
  packSize: null,
  packUnit: "none",
  barcode: null,
  label: [],
  doubt: "none",
};
const NOT_SAID = {
  amount: null,
  unit: null,
  level: null,
  packG: null,
  isRough: false,
};
type Seen = Partial<Omit<FoundItem, "draft">> & {
  draft: Partial<StockItemDraft> & { name: string };
};
const seenFood = ({ draft, ...over }: Seen): FoundItem =>
  FoundItem.parse({
    draft: { ...SEEN, ...draft },
    match: {
      kind: "new",
      product: newFood({
        id: randomUUID(),
        name: draft.name.charAt(0).toUpperCase() + draft.name.slice(1),
      }),
    },
    alternatives: [],
    nutrition: { from: "missing", refName: null, per100g: null },
    location: "fridge",
    suggested: null,
    amount: NOT_SAID,
    needsCheck: false,
    isStaple: false,
    needsLook: false,
    include: true,
    seenCounts: [null],
    ...over,
  });

/** An import whose photos were read already: real photos in Storage, and what was found in them. */
async function readImport(
  page: import("@playwright/test").Page,
  items: FoundItem[],
  { photos = 1, unusablePhotos = [] as number[] } = {},
) {
  const jpeg = await photo(page);
  const photoIds = Array.from({ length: photos }, () => randomUUID());
  for (const id of photoIds)
    for (const size of ["full", "thumb"]) {
      const { error } = await db.storage
        .from("imports")
        .upload(`${id}/${size}.jpg`, jpeg, { contentType: "image/jpeg" });
      if (error) throw error;
    }
  const { admin } = localStack();
  const own = await db.from("households").select("id").single().throwOnError();
  const id = randomUUID();
  await admin
    .from("imports")
    .insert({
      id,
      household_id: own.data.id,
      kind: "stock",
      status: "ready",
      photo_ids: photoIds,
      draft: { type: "stock", items, unusablePhotos },
    })
    .throwOnError();
  return { id, photoIds };
}
const savedAs = async (name: string) =>
  (
    await db
      .from("products")
      .select(
        "name, stock_items(location, amount, unit, level), product_aliases(alias)",
      )
      .eq("name", name)
      .throwOnError()
  ).data;

test("the review asks first what it is unsure about, and saves food as there until a number is tapped", async ({
  page,
}) => {
  const salsify = await food("Salsify", null);
  const eggs = await food("Emu eggs", null);
  const pike = await food("Smoked pike", null);
  const known = (productId: string, name: string) =>
    ({ kind: "existing", productId, name, how: "name" }) as const;
  const { id, photoIds } = await readImport(
    page,
    [
      seenFood({
        draft: { name: "pink cabbage", doubt: "identity" },
        alternatives: [{ id: salsify, name: "Salsify" }],
        needsLook: true,
        include: false,
      }),
      seenFood({
        draft: { name: "odd cheese", doubt: "identity", photoNumbers: [2] },
        needsLook: true,
        include: false,
      }),
      seenFood({ draft: { name: "loquat jam" } }),
      seenFood({ draft: { name: "loquat juice" } }),
      seenFood({
        draft: { name: "emu eggs", count: 10, countOf: "piece" },
        match: known(eggs, "Emu eggs"),
        suggested: { ...NOT_SAID, amount: 10, unit: "piece" },
      }),
      seenFood({
        draft: {
          name: "smoked pike",
          doubt: "same_item_twice",
          photoNumbers: [1, 2],
        },
        match: known(pike, "Smoked pike"),
        seenCounts: [1, 2],
      }),
    ],
    { photos: 3, unusablePhotos: [3] },
  );
  await page.goto(reviewOf(id));
  await expect(
    page.getByRole("heading", { name: "In your photos" }),
  ).toBeVisible();
  await expect(page.getByText("Photo 3 is too blurry to read.")).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: "Photo 1" })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  const rows = page.locator("section .row, section .check");
  await expect(rows.first()).toContainText("Pink cabbage");
  await expect(rows.nth(1)).toContainText("Odd cheese");
  await checkLook(page);

  await page.getByRole("button", { name: "Photo 2" }).click();
  await checkLook(page);
  await page.keyboard.press("Escape");

  // One of the similar foods they have.
  await page.getByRole("button", { name: /Pink cabbage/ }).click();
  await checkLook(page);
  await page.getByRole("radio", { name: "Salsify" }).click();
  await expect(page.getByRole("checkbox", { name: "Salsify" })).toBeChecked();
  // A number counts once it is tapped.
  await page.getByRole("button", { name: /10 left\?/ }).click();
  await expect(page.getByRole("checkbox", { name: "Emu eggs" })).toBeChecked();
  // Not wanted.
  await page.getByRole("checkbox", { name: /Loquat juice/ }).click();
  // Two photos of it, and both packs are there.
  await page.getByRole("button", { name: /Smoked pike/ }).click();
  await checkLook(page);
  await page.getByRole("radio", { name: "More than one" }).click();
  // The odd cheese stays without an answer.
  await checkLook(page);
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL("**/home");
  // Says what was left open, and not what nobody wanted.
  await expect(
    page.getByText("Odd cheese not saved", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Loquat jam" })).toBeVisible();

  const there = { location: "fridge", amount: null, unit: null, level: null };
  expect(await savedAs("Loquat jam")).toMatchObject([{ stock_items: [there] }]);
  // "pink cabbage" was a guess, so it does not become another name of Salsify.
  expect(await savedAs("Salsify")).toEqual([
    { name: "Salsify", stock_items: [there], product_aliases: [] },
  ]);
  expect(await savedAs("Emu eggs")).toMatchObject([
    { stock_items: [{ amount: 10, unit: "piece" }] },
  ]);
  expect(await savedAs("Smoked pike")).toMatchObject([
    { stock_items: [{ amount: 3, unit: "pack" }] },
  ]);
  expect(await savedAs("Odd cheese")).toEqual([]);
  expect(await savedAs("Loquat juice")).toEqual([]);
  // The photos are deleted with the save.
  await expect
    .poll(async () => (await db.storage.from("imports").list(photoIds[0])).data)
    .toEqual([]);
});

test("another name for an unsure food, a failed save keeps the answers", async ({
  page,
}) => {
  const { id } = await readImport(page, [
    seenFood({
      draft: { name: "odd cheese", doubt: "identity" },
      needsLook: true,
      include: false,
    }),
  ]);
  await page.goto(reviewOf(id));
  await page.getByRole("button", { name: /Odd cheese/ }).click();
  await page.getByRole("textbox", { name: "Another name" }).fill("quarkling");
  await page.keyboard.press("Enter");
  const row = page.getByRole("checkbox", { name: /Quarkling/ });
  await expect(row).toBeChecked();

  await page.route("**/rpc/save_import", (route) =>
    route.fulfill({ status: 400, json: { code: "P0001", message: "refused" } }),
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  await expect(row).toBeChecked();
  expect(await savedAs("Quarkling")).toEqual([]);

  await page.unroute("**/rpc/save_import");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL("**/home");
  expect(await savedAs("Quarkling")).toHaveLength(1);
});

test("a label that cannot belong to the known food asks which one, a close one is taken over quietly", async ({
  page,
}) => {
  const numbers = (proteinG: number) => ({
    kcal: 100,
    proteinG,
    carbsG: 5,
    fatG: 2,
    fiberG: null,
    satFatG: null,
    sugarsG: null,
    sodiumMg: null,
  });
  /** A saved food with 10 g protein, and a photo with a label that says something else. */
  const labelled = async (name: string, read: string, proteinG: number) => {
    const id = randomUUID();
    const nutrition = {
      source: "database",
      ref: null,
      per100g: numbers(10),
    } as const;
    await db
      .rpc("save_product", { p: productJson(newFood({ id, name, nutrition })) })
      .throwOnError();
    const item = seenFood({
      draft: { name: read },
      match: { kind: "existing", productId: id, name, how: "alias" },
      nutrition: {
        from: "label",
        refName: null,
        per100g: numbers(proteinG),
      },
    });
    return { id, item };
  };
  const far = await labelled("Loquat kefir", "salsify", 80);
  const known = await labelled("Quarkling", "quarkling", 80);
  const near = await labelled("Loquat jam", "loquat jam", 12);
  const { id } = await readImport(page, [far.item, known.item, near.item]);
  await page.goto(reviewOf(id));

  // The two that do not fit ask; the third is an ordinary row.
  const asks = page.getByRole("button", { name: /Which one\?/ });
  await expect(asks).toHaveText([/Salsify/, /Quarkling/]);
  await expect(
    page.getByRole("checkbox", { name: "Loquat jam" }),
  ).toBeChecked();
  await checkLook(page); // and no word about nutrition

  await asks.first().click();
  await expect(page.getByRole("radio")).toHaveText([/Loquat kefir/, /Salsify/]);
  await checkLook(page);
  await page.getByRole("radio", { name: /Salsify/ }).click();
  await asks.click();
  await page.getByRole("radio", { name: "Quarkling" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL("**/home");

  const { data } = await db
    .from("products")
    .select("name, protein_g, nutrition_source, stock_items(location)")
    .in("name", ["Loquat jam", "Loquat kefir", "Quarkling", "Salsify"])
    .order("name")
    .throwOnError();
  const there = [{ location: "fridge" }];
  const row = (
    name: string,
    protein_g: number,
    source: string,
    at = there,
  ) => ({
    name,
    protein_g,
    nutrition_source: source,
    stock_items: at,
  });
  expect(data).toEqual([
    row("Loquat jam", 12, "label"),
    row("Loquat kefir", 10, "database", []),
    row("Quarkling", 10, "database"),
    row("Salsify", 80, "label"),
  ]);
});

test("photos without food lead to new ones", async ({ page }) => {
  const { id, photoIds } = await readImport(page, []);
  await page.goto(reviewOf(id));
  await page.getByRole("button", { name: "New photos" }).click();
  await page.waitForURL("**/home/photos");
  await expect
    .poll(async () => (await db.storage.from("imports").list(photoIds[0])).data)
    .toEqual([]);
});

test("photos without food say so, and Cancel drops them", async ({ page }) => {
  const { id, photoIds } = await readImport(page, []);
  await page.goto(reviewOf(id));
  await expect(page.getByText("No food found.")).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await checkLook(page);
  await page.getByRole("button", { name: "Throw away" }).click();
  await page.waitForURL("**/home");
  await expect
    .poll(async () => (await db.storage.from("imports").list(photoIds[0])).data)
    .toEqual([]);
});
