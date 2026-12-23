import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { todayIn } from "../src/lib/dates";
import { type Client, signIn } from "../tests/support/local";
import { checkLook as checkOneSize } from "./look";
import { expect, signedInTest } from "./test";

const test = signedInTest("shopping");
const ROUNDS = 25; // one lucky pass proves little
/** Through two real screens a round takes seconds. LOST_ROUNDS=25 for a thorough run. */
const LOST_ROUNDS = Number(process.env.LOST_ROUNDS ?? 4);
const NOBODY = "00000000-0000-0000-0000-000000000000";

/** The look at the size of the test phone and on a small one. */
async function checkLook(page: Page) {
  await checkOneSize(page);
  const size = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 640 });
  await checkOneSize(page);
  await checkAmounts(page);
  if (size) await page.setViewportSize(size);
}

let a: Client;
let b: Client;
let shops: { id: string; name: string }[];
let foods: Map<string, { id: string; aisle: string }>;
const shopId = (name: string) =>
  shops.find((s) => s.name.startsWith(name))?.id ?? "";
const foodId = (name: string) => foods.get(name)?.id ?? "";

/** No list, nobody in a shop, no shop learned, and only rice, oats and oil at home. */
async function startOver() {
  for (const client of [a, b])
    await client
      .from("shopping_visits")
      .delete()
      .neq("id", NOBODY)
      .throwOnError();
  await a.from("shopping_lists").delete().neq("id", NOBODY).throwOnError();
  await a
    .from("product_stores")
    .delete()
    .neq("product_id", NOBODY)
    .throwOnError();
  await a.from("products").delete().like("name", "Probe%").throwOnError();
  await a.from("stock_items").delete().neq("id", NOBODY).throwOnError();
  await a
    .rpc("set_stock", {
      p: ["Basmati rice, dry", "Rolled oats", "Olive oil"].map((name) => ({
        product_id: foodId(name),
        location: "cupboard",
      })),
    })
    .throwOnError();
}

/** The household knows where it buys what, as after a few weeks. */
async function knownShops() {
  const where: Record<string, string> = {
    produce: "Safeway",
    meat_fish: "Whole Foods",
    dairy_eggs: "Costco",
  };
  await a
    .from("product_stores")
    .insert(
      [...foods.values()].map(({ id, aisle }) => ({
        product_id: id,
        store_id: shopId(where[aisle] ?? "Trader"),
      })),
    )
    .throwOnError();
}

async function plannedDates() {
  const home = await a
    .from("households")
    .select("timezone")
    .single()
    .throwOnError();
  const { data } = await a
    .from("planned_meals")
    .select("date")
    .gte("date", todayIn(home.data.timezone))
    .neq("status", "cancelled")
    .throwOnError();
  return [...new Set(data.map(({ date }) => date))].toSorted();
}
const makeList = async (dates?: string[]) =>
  (
    await a
      .rpc("create_shopping_list", { p_dates: dates ?? (await plannedDates()) })
      .throwOnError()
  ).data;

const lineOf = async (label: string) =>
  (
    await a
      .from("shopping_lines")
      .select()
      .eq("label", label)
      .is("closed_at", null)
      .maybeSingle()
      .throwOnError()
  ).data;
/** What the household has of a food: grams, or "some" if nobody knows how much. */
async function stockOf(productId: string) {
  const { data } = await a
    .from("stock_items")
    .select("amount")
    .eq("product_id", productId)
    .throwOnError();
  if (data.length === 0) return "none";
  return data.some((row) => row.amount === null)
    ? "some"
    : data.reduce((sum, row) => sum + Number(row.amount), 0);
}

test.beforeEach(async ({ context }) => {
  await context.pages(); // the household is filled first
  a ??= (await signIn("shopping", 1)).client;
  b ??= (await signIn("shopping", 2)).client;
  shops = (await a.from("stores").select("id, name").throwOnError()).data;
  const { data } = await a
    .from("products")
    .select("id, name, aisle")
    .throwOnError();
  foods = new Map(data.map((food) => [food.name, food]));
  await startOver();
});
test.afterAll(startOver);

const box = (page: Page, name: string | RegExp) =>
  page.getByRole("checkbox", {
    name: typeof name === "string" ? new RegExp(`\\b${name}\\b`) : name,
  });
const names = (page: Page) => page.locator(".list .row .what").allInnerTexts();
/** The names under one heading. */
const under = (page: Page, heading: string) =>
  page
    .locator("section", {
      has: page.getByRole("heading", { name: heading, exact: true }),
    })
    .locator(".row .what");
async function open(page: Page) {
  await page.goto("/shopping");
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
}
/** Twice at the same place, as slowly as a finger does it: the screen has changed in between. */
async function doubleTap(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const at = await target.boundingBox();
  if (!at) throw new Error("Nothing to tap");
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
}
/** Every amount fits its column. */
async function checkAmounts(page: Page) {
  const tooWide = await page
    .locator(".row .left")
    .evaluateAll((all) =>
      all
        .filter((e) => e.scrollWidth > e.clientWidth)
        .map((e) => e.textContent),
    );
  expect(tooWide, "amounts wider than their column").toEqual([]);
}

/* ---------- on the screen ---------- */

test("from Meals to a list with all planned days in two taps", async ({
  page,
}) => {
  await knownShops();
  await page.goto("/");
  await page.getByRole("link", { name: "Shopping" }).click();
  await expect(page.getByRole("heading")).toHaveText("No shopping list");
  await checkLook(page);
  await page.getByRole("button", { name: "Make a list" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText([
    "Whole Foods",
    "Safeway",
    "Trader Joe's",
    "Costco",
    "Maybe at home",
  ]);
  const { data } = await a
    .from("shopping_lists")
    .select("dates")
    .is("closed_at", null)
    .single()
    .throwOnError();
  expect(data.dates).toEqual(await plannedDates());
  await expect(under(page, "Maybe at home")).toHaveText(["Basmati rice, dry"]);
  await checkLook(page);
  await checkAmounts(page);
});

test("a tick stays in place, reaches the other phone, and says who is where", async ({
  page,
  secondPhone,
}) => {
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  const before = await names(page);
  const amount = await box(page, "Carrots").locator(".left").innerText();
  const place = await box(page, "Carrots").boundingBox();

  await box(page, "Carrots").click();
  await expect(box(page, "Carrots")).toBeChecked();
  expect(await box(page, "Carrots").boundingBox()).toEqual(place);
  await expect(box(page, "Carrots").locator(".left")).toHaveText(amount);
  await expect(box(page, "Carrots").locator(".note")).toHaveCount(0);

  await expect(box(secondPhone, "Carrots")).toBeChecked();
  await expect(box(secondPhone, "Carrots").locator(".note")).toHaveText(
    "Adult 1",
  );
  const heading = (shop: string) =>
    secondPhone.locator(".heading", { hasText: shop });
  await expect(heading("Safeway")).toContainText("Adult 1 is here");
  await expect(heading("Costco")).not.toContainText("is here");
  await expect(page.getByText("is here")).toHaveCount(0);
  await checkLook(secondPhone);

  // The next shop: one adult is in one place.
  await box(page, "Feta").click();
  await expect(heading("Costco")).toContainText("Adult 1 is here");
  await expect(heading("Safeway")).not.toContainText("is here");
  expect(await names(page)).toEqual(before);
  expect(await names(secondPhone)).toEqual(before);

  // Untick: not bought after all, on both phones and in the kitchen.
  await expect
    .poll(async () => (await lineOf("Carrots"))?.checked_at)
    .toBeTruthy();
  expect(await stockOf(foodId("Carrots"))).toBeGreaterThan(0);
  await page.waitForTimeout(600); // later than a double tap
  await box(page, "Carrots").click();
  await expect(box(secondPhone, "Carrots")).not.toBeChecked();
  expect(await stockOf(foodId("Carrots"))).toBe(0);
});

test("no amount and no row changes when everything is ticked", async ({
  page,
}) => {
  await knownShops();
  await makeList();
  await open(page);
  const rows = page.getByRole("checkbox");
  const look = () =>
    rows.evaluateAll((all) =>
      all.map((row) => [
        row.querySelector(".left")?.textContent,
        row.querySelector(".what")?.textContent,
        row.getBoundingClientRect().top + scrollY,
      ]),
    );
  const before = await look();
  expect(before.length).toBeGreaterThan(10);
  for (const row of await rows.all()) await row.press("Space");
  await expect(page.getByRole("checkbox", { checked: false })).toHaveCount(0);
  expect(await look()).toEqual(before);
  await expect
    .poll(async () => {
      const { data } = await a
        .from("shopping_lines")
        .select("id")
        .is("closed_at", null)
        .not("checked_at", "is", null)
        .throwOnError();
      return data.length;
    })
    .toBe(before.length);
  await page.reload();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(
    before.length,
  );
  expect(await look()).toEqual(before);
});

test("the other adult arriving at a shop moves no row, also on a small phone", async ({
  page,
}) => {
  await knownShops();
  await makeList();
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page);
  const tops = () =>
    page
      .locator(".row")
      .evaluateAll((all) =>
        all.map((row) => row.getBoundingClientRect().top + scrollY),
      );
  const before = await tops();
  // The longest names of shops, so the note has no room beside them.
  for (const [shop, food] of [
    ["Whole Foods", "Beef stew meat"],
    ["Trader Joe's", "Pasta, dry"],
  ] as const) {
    const line = await lineOf(food);
    await b
      .rpc("check_item", {
        p_item_id: line?.id ?? "",
        p_checked: true,
        p_bought_g: Number(line?.need_g),
        p_store_id: shopId(shop),
      })
      .throwOnError();
    await expect(page.locator(".heading", { hasText: shop })).toContainText(
      "Adult 2 is here",
    );
    expect(await tops()).toEqual(before);
    await checkLook(page);
  }
});

test("a visit is over after two hours", async ({ page }) => {
  await knownShops();
  const list = await makeList();
  const hours = (n: number) =>
    new Date(Date.now() - n * 3_600_000).toISOString();
  await a
    .from("shopping_lists")
    .update({ created_at: hours(5) })
    .eq("id", list)
    .throwOnError();
  const line = await lineOf("Carrots");
  const visit = async (at: string) => {
    await b.from("shopping_visits").delete().neq("id", NOBODY).throwOnError();
    await b
      .rpc("check_item", {
        p_item_id: line?.id ?? "",
        p_checked: true,
        p_bought_g: 100,
        p_store_id: shopId("Safeway"),
        p_at: at,
      })
      .throwOnError();
  };
  await visit(hours(1.9));
  await open(page);
  await expect(page.getByText("Adult 2 is here")).toBeVisible();
  await visit(hours(2.1)); // ticked long ago without signal, sent only now
  await expect(page.getByText("Adult 2 is here")).toHaveCount(0);
});

test("two quick taps on a row are one", async ({ page }) => {
  await makeList();
  await open(page);
  await doubleTap(page, box(page, "Onions"));
  await expect(box(page, "Onions")).toBeChecked();
  await expect
    .poll(async () => (await lineOf("Onions"))?.checked_at)
    .toBeTruthy();
  await page.waitForTimeout(600);
  await expect(box(page, "Onions")).toBeChecked();
});

test("a double tap does nothing to what moves under the finger", async ({
  page,
}) => {
  await a
    .rpc("set_stock", {
      p: ["Pasta, dry", "Kidney beans, canned"].map((name) => ({
        product_id: foodId(name),
        location: "cupboard",
      })),
    })
    .throwOnError();
  await makeList();
  await open(page);
  const maybe = under(page, "Maybe at home");
  await expect(maybe).toHaveCount(3);
  // The next row moves up to where the first one was.
  await doubleTap(page, page.getByRole("button", { name: /Buy$/ }).first());
  await expect(maybe).toHaveCount(2);
  await page.waitForTimeout(600);
  await expect(maybe).toHaveCount(2);

  // The toast goes, and a row of the list lies where its button was.
  await page.evaluate(() => scrollTo(0, 0));
  await page.getByLabel("Add something").fill("Candles");
  await page.getByLabel("Add something").press("Enter");
  const undo = page.getByRole("button", { name: "Undo" });
  const place = await undo.boundingBox();
  await doubleTap(page, undo);
  await expect(box(page, "Candles")).toHaveCount(0);
  const beneath = await page.evaluate(
    ([x = 0, y = 0]) =>
      document.elementFromPoint(x, y)?.closest('[role="checkbox"]') !== null,
    place ? [place.x + place.width / 2, place.y + place.height / 2] : [],
  );
  expect(beneath, "a row lies under the toast").toBe(true);
  await page.waitForTimeout(600);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);

  // Two rows ticked quickly are two ticks.
  await box(page, "Carrots").click();
  await box(page, "Cucumber").click();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
});

test("Edit moves an item to another shop, and only that item", async ({
  page,
  secondPhone,
}) => {
  await makeList();
  await open(page);
  await open(secondPhone);
  // A new household knows no shops: everything stands under the first one.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText([
    "Whole Foods",
    "Maybe at home",
  ]);
  const before = await names(page);
  await page.getByRole("button", { name: "Edit" }).click();
  await checkLook(page);
  await page.getByRole("button", { name: /Feta/ }).click();
  await checkLook(page);
  await page.getByRole("radio", { name: "Costco" }).click();
  await expect(page.getByRole("radio", { name: "Costco" })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  for (const phone of [page, secondPhone]) {
    await expect(under(phone, "Costco")).toHaveText(["Feta"]);
    expect(await under(phone, "Whole Foods").allInnerTexts()).toEqual(
      before.filter((name) => name !== "Feta"),
    );
  }
  // The next list remembers.
  const old = await lineOf("Feta");
  await a.rpc("close_shopping_list", { p_list_id: old?.list_id ?? "" });
  await makeList();
  await expect(under(page, "Costco")).toContainText(["Feta"]);
  expect((await lineOf("Feta"))?.is_suggested_store).toBe(false);
});

test("I already have this, Buy, and their Undo", async ({ page }) => {
  await makeList();
  await open(page);
  const stock = await stockOf(foodId("Basmati rice, dry"));

  await page.getByRole("button", { name: /Basmati rice.*Buy/ }).click();
  await expect(page.getByText("Basmati rice, dry: on the list")).toBeVisible();
  await expect(box(page, "Basmati rice")).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: /Basmati rice.*Buy/ }),
  ).toBeVisible();
  await expect
    .poll(async () => (await lineOf("Basmati rice, dry"))?.state)
    .toBe("check");
  expect(await stockOf(foodId("Basmati rice, dry"))).toBe(stock);

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: /Beef stew meat/ }).click();
  await page.getByRole("button", { name: "I already have this" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Beef stew meat: at home")).toBeVisible();
  await expect(box(page, "Beef stew meat")).toHaveCount(0);
  await expect
    .poll(async () => (await lineOf("Beef stew meat")) === null)
    .toBe(true);
  expect(await stockOf(foodId("Beef stew meat"))).toBe("some");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(page, "Beef stew meat")).toBeVisible();
  await expect
    .poll(async () => (await lineOf("Beef stew meat"))?.state)
    .toBe("buy");
  expect(await stockOf(foodId("Beef stew meat"))).toBe("none");
  await expect(box(page, "Beef stew meat")).toHaveCount(1);
});

test("hand-written things: added, removed, undone, and taken to the next list", async ({
  page,
  secondPhone,
}) => {
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  const add = async (text: string) => {
    await page.getByLabel("Add something").fill(text);
    await page.getByLabel("Add something").press("Enter");
  };
  await add("2 rolls paper towels");
  await expect(page.getByText("Paper towels: added")).toBeVisible();
  await expect(box(secondPhone, "2 rolls Paper towels")).toBeVisible();
  await add("ground beef");
  await expect(under(secondPhone, "Whole Foods")).toContainText([
    "Ground beef",
  ]);
  await add("Paper Towels");
  await expect(
    page.getByText("Paper Towels: already on the list"),
  ).toBeVisible();
  await expect(box(page, /Paper towels/i)).toHaveCount(1);

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: /Ground beef/ }).click();
  await expect(
    page.getByRole("button", { name: "I already have this" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Remove from the list" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(box(secondPhone, "Ground beef")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(secondPhone, "Ground beef")).toBeVisible();

  await box(page, "Ground beef").click();
  await expect(box(secondPhone, "Ground beef")).toBeChecked();
  await page.getByRole("button", { name: "Finish this list" }).click();
  await expect(page.getByText("No shopping list")).toBeVisible();
  await expect(secondPhone.getByText("No shopping list")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(page, "Ground beef")).toBeChecked();
  await expect(box(secondPhone, "Ground beef")).toBeChecked();

  await page.getByRole("button", { name: "Finish this list" }).click();
  await page.getByRole("button", { name: "Make a list" }).click();
  await expect(box(page, "2 rolls Paper towels")).toBeVisible();
  await expect(box(page, "Ground beef")).toHaveCount(0);
});

test("a day can be left out, and the list follows", async ({ page }) => {
  await makeList();
  const dates = await plannedDates();
  await open(page);
  await page.getByRole("button", { name: /^For/ }).click();
  await checkLook(page);
  const days = page.getByRole("dialog").getByRole("checkbox");
  await expect(days).toHaveCount(dates.length);
  await days.nth(1).click();
  await expect(days.nth(1)).not.toBeChecked();
  await expect
    .poll(
      async () =>
        (
          await a
            .from("shopping_lists")
            .select("dates")
            .is("closed_at", null)
            .single()
        ).data?.dates,
    )
    .toEqual(dates.filter((_, i) => i !== 1));
  for (const i of [0, 2, 3]) await days.nth(i).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("No days")).toBeVisible();
  await expect(page.getByText("Nothing to buy")).toBeVisible();
  await checkLook(page);
});

test("a plan that needs more reopens a ticked row, and an untick goes back to what was bought", async ({
  page,
}) => {
  const [first = "", ...rest] = await plannedDates();
  await makeList();
  const all = Number((await lineOf("Tomatoes"))?.need_g);
  await makeList([first]);
  const part = Number((await lineOf("Tomatoes"))?.need_g);
  expect(part).toBeGreaterThan(0);
  expect(all).toBeGreaterThan(part * 1.1);
  await open(page);
  await box(page, "Tomatoes").click();
  await expect.poll(() => stockOf(foodId("Tomatoes"))).toBe(part);

  await makeList([first, ...rest]);
  const row = box(page, "Tomatoes");
  await expect(row).not.toBeChecked();
  await expect(row.locator(".note")).toHaveText("more");
  await expect(row.locator(".left")).toHaveText(
    String(Math.ceil((all - part) / 125 - 0.05)),
  );
  await checkLook(page);
  await row.click();
  await expect(row).toBeChecked();
  await expect.poll(() => stockOf(foodId("Tomatoes"))).toBe(all);
  await page.waitForTimeout(600);
  await row.click();
  await expect(row).not.toBeChecked();
  await expect.poll(() => stockOf(foodId("Tomatoes"))).toBe(part);
});

test("a canceled meal: what was bought for it stands apart", async ({
  page,
}) => {
  const dates = await plannedDates();
  await makeList();
  const beef = await lineOf("Beef stew meat");
  await b
    .rpc("check_item", {
      p_item_id: beef?.id ?? "",
      p_checked: true,
      p_bought_g: beef?.need_g,
    })
    .throwOnError();
  const { data: meals } = await a
    .from("planned_meals")
    .select("date, title")
    .in("date", dates)
    .throwOnError();
  await makeList(
    dates.filter(
      (date) => !meals.some((m) => m.date === date && /beef/i.test(m.title)),
    ),
  );
  await open(page);
  await expect(under(page, "Bought, not needed now")).toHaveText([
    "Beef stew meat",
  ]);
  await expect(box(page, "Beef stew meat")).toHaveCount(0);
  await checkLook(page);
});

test("a pack much bigger than needed: freeze the rest", async ({ page }) => {
  await a
    .from("product_stores")
    .insert({
      product_id: foodId("Beef stew meat"),
      store_id: shopId("Costco"),
      pack_g: 5000,
    })
    .throwOnError();
  await makeList();
  const need = Number((await lineOf("Beef stew meat"))?.need_g);
  await open(page);
  await box(page, "Beef stew meat").click();
  await expect(page.getByText("Freeze the rest?")).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Freeze", exact: true }).click();
  const places = async () =>
    Object.fromEntries(
      (
        await a
          .from("stock_items")
          .select("location, amount")
          .eq("product_id", foodId("Beef stew meat"))
          .throwOnError()
      ).data.map((row) => [row.location, Number(row.amount)]),
    );
  await expect.poll(places).toEqual({ fridge: need, freezer: 5000 - need });
  await box(page, "Beef stew meat").click();
  await expect.poll(places).toEqual({ fridge: 0, freezer: 0 });
});

/* ---------- no signal ---------- */

test("ticks without signal show at once, wait, and are sent in order", async ({
  page,
  context,
  secondPhone,
}) => {
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  await context.setOffline(true);
  await box(page, "Carrots").click();
  await expect(box(page, "Carrots")).toBeChecked();
  await expect(page.getByText("No signal. 1 tick waiting.")).toBeVisible();
  await box(page, "Onions").click();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();
  await expect(box(page, "Onions").locator(".note")).toHaveText("not sent");
  await checkLook(page);
  // Changed their mind: the last tap counts.
  await page.waitForTimeout(600);
  await box(page, "Carrots").click();
  await expect(box(page, "Carrots")).not.toBeChecked();
  await expect(page.getByText("No signal. 3 ticks waiting.")).toBeVisible();
  await expect(box(secondPhone, "Onions")).not.toBeChecked();

  await context.setOffline(false);
  await expect(page.getByText(/No signal/)).toHaveCount(0);
  await expect(box(secondPhone, "Onions")).toBeChecked();
  await expect(box(page, "Onions").locator(".note")).toHaveCount(0);
  await expect(box(secondPhone, "Carrots")).not.toBeChecked();
  expect(await stockOf(foodId("Carrots"))).toBe(0);
});

test("a phone that says it is online but reaches nothing keeps its ticks, also through a reload", async ({
  page,
}) => {
  await makeList();
  await open(page);
  await expect(box(page, "Onions")).toBeVisible();
  await page.route("**/rest/v1/**", (route) => route.abort());
  await box(page, "Onions").click();
  await box(page, "Feta").click();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();

  // To another tab and back.
  await page.getByRole("link", { name: "At home" }).click();
  await expect(page).toHaveURL(/\/home/);
  await page.getByRole("link", { name: "Shopping" }).click();
  await expect(box(page, "Onions")).toBeChecked();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();

  await page.reload();
  await expect(box(page, "Onions")).toBeChecked();
  await expect(box(page, "Feta")).toBeChecked();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();
  expect((await lineOf("Onions"))?.checked_at).toBeNull();

  // Sent from any page, once there is signal.
  await page.goto("/recipes");
  await page.unroute("**/rest/v1/**");
  await expect
    .poll(async () => (await lineOf("Feta"))?.checked_at, { timeout: 15_000 })
    .toBeTruthy();
  expect((await lineOf("Onions"))?.checked_at).toBeTruthy();
  const kept = () =>
    page.evaluate(
      () =>
        Object.keys(localStorage).filter((key) => key.includes(":change:"))
          .length,
    );
  await expect.poll(kept).toBe(0);
});

test("the answer got lost after the tick was written: it is sent again and counts once", async ({
  page,
}) => {
  await makeList();
  await open(page);
  let calls = 0;
  await page.route("**/rpc/check_item", async (route) => {
    calls++;
    if (calls > 2) return route.continue();
    await route.fetch(); // the database gets it
    await route.abort(); // the phone never hears back
  });
  await box(page, "Pasta").click();
  await expect.poll(() => calls, { timeout: 15_000 }).toBeGreaterThan(2);
  await expect(page.getByText(/No signal/)).toHaveCount(0);
  await expect(box(page, "Pasta")).toBeChecked();
  const line = await lineOf("Pasta, dry");
  expect(await stockOf(foodId("Pasta, dry"))).toBe(Number(line?.bought_g));
  expect(Number(line?.bought_g)).toBeLessThan(Number(line?.need_g) + 454);
});

test("every change whose answer got lost is sent again and happens once", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await knownShops();
  await a
    .from("product_stores")
    .upsert({
      product_id: foodId("Beef stew meat"),
      store_id: shopId("Whole Foods"),
      pack_g: 5000,
    })
    .throwOnError();
  await makeList();
  await open(page);
  const seen = new Map<string, number>();
  await page.route("**/rest/v1/rpc/*", async (route) => {
    const key = `${route.request().url()} ${route.request().postData()}`;
    const times = (seen.get(key) ?? 0) + 1;
    seen.set(key, times);
    if (times > 1) return route.continue();
    await route.fetch(); // the database gets it
    await route.abort(); // the phone never hears back
  });
  /** Everything has been sent, each change twice, and nothing was refused. */
  const sent = async (changes: number) => {
    await expect
      .poll(() => [...seen.values()], { timeout: 15_000 })
      .toEqual(Array(changes).fill(2));
    await expect(page.getByText(/No signal/)).toHaveCount(0);
    await expect(
      page.locator(".toast", { hasText: /not saved|no longer|already/i }),
    ).toHaveCount(0);
    seen.clear();
  };
  const undo = page.getByRole("button", { name: "Undo" });
  const rice = foodId("Basmati rice, dry");
  const beef = foodId("Beef stew meat");

  await page.getByRole("button", { name: /Basmati rice.*Buy/ }).click();
  await sent(1);
  expect((await lineOf("Basmati rice, dry"))?.state).toBe("buy");
  expect(await stockOf(rice)).toBe(0);
  await undo.click();
  await sent(1);
  expect((await lineOf("Basmati rice, dry"))?.state).toBe("check");
  expect(await stockOf(rice)).toBe("some");

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: /Beef stew meat/ }).click();
  await page.getByRole("radio", { name: "Costco" }).click();
  await sent(1);
  expect((await lineOf("Beef stew meat"))?.store_id).toBe(shopId("Costco"));
  await page.getByRole("radio", { name: "Whole Foods" }).click();
  await sent(1);
  await page.getByRole("button", { name: "I already have this" }).click();
  await sent(1);
  expect(await lineOf("Beef stew meat")).toBeNull();
  await undo.click();
  await sent(1);
  expect((await lineOf("Beef stew meat"))?.state).toBe("buy");
  expect(await stockOf(beef)).toBe("none");
  await page.getByRole("button", { name: "Done" }).click();

  const need = Number((await lineOf("Beef stew meat"))?.need_g);
  await box(page, "Beef stew meat").click();
  await page.getByRole("button", { name: "Freeze", exact: true }).click();
  await sent(2);
  const { data: places } = await a
    .from("stock_items")
    .select("location, amount")
    .eq("product_id", beef)
    .throwOnError();
  expect(
    Object.fromEntries(places.map((p) => [p.location, Number(p.amount)])),
  ).toEqual({ fridge: need, freezer: 5000 - need });

  await page.getByLabel("Add something").fill("Candles");
  await page.getByLabel("Add something").press("Enter");
  await sent(1);
  await expect(box(page, "Candles")).toHaveCount(1);
  await undo.click();
  await sent(1);
  expect(await lineOf("Candles")).toBeNull();

  await page.getByRole("button", { name: "Finish this list" }).click();
  await sent(1);
  await expect(page.getByText("No shopping list")).toBeVisible();
  await undo.click();
  await sent(1);
  await expect(box(page, "Beef stew meat")).toBeChecked();
  expect(await stockOf(beef)).toBe(5000);
  const { data: lists } = await a
    .from("shopping_lists")
    .select("closed_at")
    .throwOnError();
  expect(lists).toEqual([{ closed_at: null }]);
});

test("Undo still works after the page was loaded again before it was sent", async ({
  page,
}) => {
  await makeList();
  await open(page);
  const rice = foodId("Basmati rice, dry");
  await page.getByRole("button", { name: /Basmati rice.*Buy/ }).click();
  await expect.poll(() => stockOf(rice)).toBe(0);
  await page.route("**/rest/v1/**", (route) => route.abort());
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("No signal. 1 change waiting.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No signal. 1 change waiting.")).toBeVisible();
  await expect(under(page, "Maybe at home")).toHaveText(["Basmati rice, dry"]);
  await page.unroute("**/rest/v1/**");
  await expect.poll(() => stockOf(rice), { timeout: 15_000 }).toBe("some");
  expect((await lineOf("Basmati rice, dry"))?.state).toBe("check");
});

test("a refused tick reopens the row and says so", async ({ page }) => {
  await makeList();
  await open(page);
  await page.route("**/rpc/check_item", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        code: "42501",
        message: "no",
        details: null,
        hint: null,
      }),
    }),
  );
  await box(page, "Onions").click();
  await expect(page.getByText("Onions: not saved")).toBeVisible();
  await expect(box(page, "Onions")).not.toBeChecked();
  await page.unroute("**/rpc/check_item");

  // Taken off the list on the other phone, while this one shows it.
  const id = randomUUID();
  await b
    .rpc("add_shopping_item", { p_id: id, p_label: "Candles" })
    .throwOnError();
  await expect(box(page, "Candles")).toBeVisible();
  await page.route("**/rest/v1/shopping_l*", (route) => route.abort());
  await b.rpc("remove_shopping_item", { p_item_id: id }).throwOnError();
  await box(page, "Candles").click();
  await expect(page.getByText("Candles: no longer on the list")).toBeVisible();
  await page.unroute("**/rest/v1/shopping_l*");
});

test("both phones tick while one has no signal: every purchase counts once", async ({
  page,
  context,
  secondPhone,
}) => {
  test.setTimeout(30_000 + LOST_ROUNDS * 10_000);
  await knownShops();
  for (let round = 0; round < LOST_ROUNDS; round++) {
    await makeList();
    await open(page);
    await open(secondPhone);
    const mine = ["Carrots", "Onions", "Pasta", "Feta"];
    const theirs = ["Feta", "Pasta", "Beef stew meat", "Potatoes"];
    await context.setOffline(true);
    for (const name of mine) await box(page, name).click();
    for (const name of theirs) await box(secondPhone, name).click();
    await expect(page.getByText("No signal. 4 ticks waiting.")).toBeVisible();
    await expect(box(secondPhone, "Potatoes")).toBeChecked();
    await context.setOffline(false);
    for (const phone of [page, secondPhone])
      for (const name of [...mine, ...theirs])
        await expect(box(phone, name)).toBeChecked({ timeout: 15_000 });
    await expect(page.getByText(/No signal/)).toHaveCount(0);
    const { data } = await a
      .from("shopping_lines")
      .select()
      .is("closed_at", null)
      .not("checked_at", "is", null)
      .throwOnError();
    expect(data).toHaveLength(6);
    for (const line of data)
      expect(await stockOf(line.product_id ?? ""), line.label).toBe(
        Number(line.bought_g),
      );
    await startOver();
    await knownShops();
  }
});

test("a first visit without signal says so and tries again", async ({
  page,
}) => {
  await makeList();
  await page.route("**/rest/v1/shopping*", (route) => route.abort());
  await page.goto("/shopping");
  await expect(page.getByText("The list did not load")).toBeVisible({
    timeout: 15_000,
  });
  await checkLook(page);
  await page.unroute("**/rest/v1/shopping*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(box(page, "Onions")).toBeVisible();
});

/* ---------- two phones at the same moment, straight at the database ---------- */

/** A food with packs of 500 g and nothing at home, on the open list with 900 g to buy: two packs. */
async function probe() {
  const id = randomUUID();
  const name = `Probe ${id}`;
  await a
    .rpc("save_product", {
      p: {
        id,
        name,
        aisle: "other",
        food_group: "other",
        location: "cupboard",
        nutrition_source: "missing",
        usable_fraction: 1,
        pack_g: 500,
        measures: [],
      },
    })
    .throwOnError();
  const { data } = await a
    .from("shopping_items")
    .insert({
      list_id: await makeList([]),
      source: "manual",
      product_id: id,
      label: name,
      need_g: 900,
    })
    .select("id")
    .single()
    .throwOnError();
  return { product: id, item: data.id };
}
const tick = (phone: Client, item: string, boughtG = 1000, checked = true) =>
  phone
    .rpc("check_item", {
      p_item_id: item,
      p_checked: checked,
      p_bought_g: boughtG,
      p_store_id: shopId("Costco"),
    })
    .throwOnError();
const boughtOf = async (item: string) =>
  Number(
    (
      await a
        .from("shopping_items")
        .select("bought_g")
        .eq("id", item)
        .single()
        .throwOnError()
    ).data.bought_g,
  );

test("both tick the same item at once: bought once", async () => {
  for (let round = 0; round < ROUNDS; round++) {
    const { product, item } = await probe();
    await Promise.all([a, b, a].map((phone) => tick(phone, item)));
    expect(await stockOf(product)).toBe(1000);
    expect(await boughtOf(item)).toBe(1000);
  }
});

test("both tick different items at once: each is bought once", async () => {
  const items = await Promise.all([probe(), probe(), probe(), probe()]);
  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all(items.map(({ item }, i) => tick(i % 2 ? a : b, item)));
    for (const { product, item } of items) {
      expect(await stockOf(product)).toBe(1000);
      await tick(a, item, 0, false);
      expect(await stockOf(product)).toBe(0);
    }
  }
});

test("one ticks, the other unticks: stock and list agree", async () => {
  const { product, item } = await probe();
  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all(
      round % 2
        ? [tick(a, item), tick(b, item, 0, false)]
        : [tick(b, item, 0, false), tick(a, item)],
    );
    const bought = await boughtOf(item);
    expect([0, 1000]).toContain(bought);
    expect(await stockOf(product)).toBe(bought);
  }
});

test("one ticks while the other changes the days: bought once, and the rest stays open", async () => {
  const dates = await plannedDates();
  const product = foodId("Tomatoes");
  for (let round = 0; round < ROUNDS; round++) {
    await makeList(dates.slice(0, 1));
    const line = await lineOf("Tomatoes");
    const need = Number(line?.need_g);
    await Promise.all([
      tick(a, line?.id ?? "", need),
      b.rpc("create_shopping_list", { p_dates: dates }).throwOnError(),
    ]);
    // The tick that waited for signal arrives again, after the list has grown.
    await tick(a, line?.id ?? "", need);
    expect(await stockOf(product)).toBe(need);
    const after = await lineOf("Tomatoes");
    expect(Number(after?.bought_g)).toBe(need);
    expect(Number(after?.need_g)).toBeGreaterThan(need);
    await startOver();
  }
});

test("an old tick takes nothing back from a later one", async () => {
  const { product, item } = await probe();
  await tick(a, item, 1500);
  await tick(b, item, 1000);
  expect(await stockOf(product)).toBe(1500);
});

test("something of unknown size: an untick leaves the kitchen as it was", async () => {
  const { product, item } = await probe();
  await a
    .from("shopping_items")
    .update({ need_g: 0 })
    .eq("id", item)
    .throwOnError();
  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all([tick(a, item, 0), tick(b, item, 0), tick(a, item, 0)]);
    expect(await stockOf(product)).toBe("some");
    await Promise.all([tick(a, item, 0, false), tick(b, item, 0, false)]);
    expect(await stockOf(product)).toBe("none");
  }
});

test("both write the same thing down at once: one line", async () => {
  await makeList([]);
  for (let round = 0; round < ROUNDS; round++) {
    const p_label = `Soap ${round}`;
    const ids = await Promise.all(
      [a, b].map(
        async (phone) =>
          (
            await phone
              .rpc("add_shopping_item", { p_id: randomUUID(), p_label })
              .throwOnError()
          ).data,
      ),
    );
    expect(ids[0]).toBe(ids[1]);
  }
});

test("a visit can be written only for oneself", async () => {
  await makeList();
  const me = (await a.auth.getClaims()).data?.claims.sub ?? "";
  const { error } = await b
    .from("shopping_visits")
    .insert({ user_id: me, store_id: shopId("Costco") });
  expect(error?.code).toBe("42501");
});

/* ---------- a household with people and no food ---------- */

const emptyTest = signedInTest("empty");
emptyTest(
  "no meals and no food: a list for what people type",
  async ({ page }) => {
    const { client } = await signIn("empty", 1);
    const clean = () =>
      client.from("shopping_lists").delete().neq("id", NOBODY).throwOnError();
    await clean();
    await page.goto("/shopping");
    await page.getByRole("button", { name: "Make a list" }).click();
    await expect(page.getByText("Nothing to buy")).toBeVisible();
    await expect(page.getByText("No days")).toBeVisible();
    await checkLook(page);
    await page.getByRole("button", { name: /^For/ }).click();
    await checkLook(page);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Done" })
      .click();
    await page.getByLabel("Add something").fill("Batteries");
    await page.getByLabel("Add something").press("Enter");
    await expect(box(page, "Batteries")).toBeVisible();
    await expect(page.getByText("Nothing to buy")).toHaveCount(0);
    await checkLook(page);
    await clean();
  },
);
