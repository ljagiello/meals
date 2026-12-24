import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { SLOTS } from "../src/domain/drafts";
import { nameOfOne } from "../src/domain/step-text";
import { addDays, todayIn } from "../src/lib/dates";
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
type Food = { id: string; name: string; location: string; need: number };
/** Foods of the sample plan, chosen by what a test needs and never by name: the samples change. */
let foods: {
  veg: [Food, Food, Food];
  dairy: Food;
  meat: Food;
  dry: Food;
  /** Kept in a cupboard. The first one is always there, and nobody knows how much. */
  home: [Food, Food];
  /** Sold loose. `day` needs some of it, all days together need more. */
  grows: Food & { day: string };
  /** Only this day needs it. */
  once: Food & { day: string };
  /** Needed by the pinch: a new household is asked about them until somebody says that they are there. */
  pinches: Food[];
};
const shopId = (name: string) =>
  shops.find((s) => s.name.startsWith(name))?.id ?? "";

/** At home, and nobody knows how much. */
const some = (...list: Food[]) =>
  a
    .rpc("set_stock", {
      p: list.map(({ id, location }) => ({ product_id: id, location })),
    })
    .throwOnError();

/** No list, nobody in a shop, no shop learned, and nothing at home. */
async function clear() {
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
}
/** The same, but one planned food is at home, and what is needed by the pinch. */
async function startOver() {
  await clear();
  await some(foods.home[0], ...foods.pinches);
}

async function chooseFoods(): Promise<typeof foods> {
  await clear();
  const { data: products } = await a
    .from("products")
    .select("id, location")
    .throwOnError();
  const where = new Map(products.map(({ id, location }) => [id, location]));
  const linesFor = async (days: string[]) => {
    await makeList(days);
    const { data } = await a
      .from("shopping_lines")
      .select("product_id, label, aisle, need_g, pack_g, state")
      .is("closed_at", null)
      .order("label")
      .throwOnError();
    return data.flatMap((line) =>
      line.product_id
        ? [
            {
              ...line,
              id: line.product_id,
              name: line.label,
              location: where.get(line.product_id) ?? "",
              need: Number(line.need_g),
            },
          ]
        : [],
    );
  };
  const need = <T>(found: T | undefined, what: string): T => {
    if (found === undefined) throw new Error(`The sample plan has no ${what}`);
    return found;
  };
  const days = await plannedDates();
  const all = await linesFor(days);
  const byDay = new Map<string, typeof all>();
  for (const day of days) byDay.set(day, await linesFor([day]));
  const [veg1, veg2, veg3] = all.filter((l) => l.aisle === "produce");
  const other = all.filter(
    (l) => !["produce", "meat_fish", "dairy_eggs"].includes(l.aisle),
  );
  const pinches = all.filter((l) => l.state === "check");
  await some(...other);
  const [home1, home2, dry] = (await linesFor(days)).filter(
    (l) => l.state === "check" && !pinches.some(({ id }) => id === l.id),
  );
  const onDays = all.flatMap((food) =>
    days.flatMap((day) => {
      const part = byDay.get(day)?.find((l) => l.id === food.id)?.need ?? 0;
      return part > 0 && food.id !== home1?.id ? [{ ...food, day, part }] : [];
    }),
  );
  return {
    veg: [
      need(veg1, "vegetable"),
      need(veg2, "second vegetable"),
      need(veg3, "third vegetable"),
    ],
    dairy: need(
      all.find((l) => l.aisle === "dairy_eggs"),
      "dairy",
    ),
    meat: need(
      all.find(
        (l) =>
          l.aisle === "meat_fish" && l.location !== "freezer" && l.need < 3000,
      ),
      "meat",
    ),
    home: [need(home1, "dry food"), need(home2, "second dry food")],
    // As it stands on a list when none of it is at home.
    dry: need(
      all.find((l) => l.id === dry?.id),
      "third dry food",
    ),
    grows: need(
      onDays.find((l) => l.pack_g === null && l.need > l.part * 1.2 + 20),
      "loose food that is needed on two days",
    ),
    once: need(
      onDays.find((l) => onDays.filter((o) => o.id === l.id).length === 1),
      "food that is needed on one day only",
    ),
    pinches,
  };
}

/** The household knows where it buys what, as after a few weeks. */
async function knownShops() {
  const where: Record<string, string> = {
    produce: "Safeway",
    meat_fish: "Whole Foods",
    dairy_eggs: "Costco",
  };
  const { data } = await a.from("products").select("id, aisle").throwOnError();
  await a
    .from("product_stores")
    .insert(
      data.map(({ id, aisle }) => ({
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

/** The line of a food, or of something typed by hand. */
const lineOf = async (what: Food | string) =>
  (
    await a
      .from("shopping_lines")
      .select()
      .eq(
        typeof what === "string" ? "label" : "product_id",
        typeof what === "string" ? what : what.id,
      )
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
/** Grams by place. */
async function placesOf(productId: string): Promise<Record<string, number>> {
  const { data } = await a
    .from("stock_items")
    .select("location, amount")
    .eq("product_id", productId)
    .throwOnError();
  return Object.fromEntries(
    data.map((row) => [row.location, Number(row.amount)]),
  );
}

test.beforeEach(async ({ context }) => {
  await context.pages(); // the household is filled first
  a ??= (await signIn("shopping", 1)).client;
  b ??= (await signIn("shopping", 2)).client;
  shops = (await a.from("stores").select("id, name").throwOnError()).data;
  foods ??= await chooseFoods();
  await startOver();
});
test.afterAll(startOver);

/** The name in a row. One onion is "Onion", two cans are not called canned again, two bunches are "bunches of chives": the samples decide how many are needed. */
function rowName(what: Food | string) {
  const name = typeof what === "string" ? what : what.name;
  const inCans = name.replace(/^canned (.)/i, (_, first: string) =>
    first.toUpperCase(),
  );
  const small = `${name[0]?.toLowerCase()}${name.slice(1)}`;
  const either = [
    name,
    nameOfOne(name),
    inCans,
    `bunches of ${small}`,
    `pieces of ${small}`,
  ]
    .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  return new RegExp(`^(?:${either})$`);
}
/** The name in a row, without the remark beside it and the line below it. */
const NAME = ".what > span:not(.note, .under)";
/** The row with exactly this name. */
const withName = (page: Page, what: Food | string) => ({
  has: page.locator(NAME, { hasText: rowName(what) }),
});
const box = (page: Page, what: Food | string) =>
  page.getByRole("checkbox").filter(withName(page, what));
/** A row that is not ticked: with "Buy" or "Move". */
const button = (page: Page, what: Food | string) =>
  page.getByRole("button").filter(withName(page, what));
const names = (page: Page) => page.locator(`.list ${NAME}`).allInnerTexts();
/** The names under one heading. */
const under = (page: Page, heading: string) =>
  page
    .locator("section", {
      has: page.getByRole("heading", { name: heading, exact: true }),
    })
    .locator(NAME);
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
/** The same meals once more on a later day. Returns their ids. */
async function copyMeals(from: string, to: string) {
  const { data } = await a
    .from("planned_meals")
    .select(
      "slot, recipe_id, title, planned_components(*, portions(eater_id, grams)), planned_meal_eaters(eater_id, status)",
    )
    .eq("date", from)
    .throwOnError();
  const meals = data.map((meal) => ({
    id: randomUUID(),
    date: to,
    slot: meal.slot,
    recipe_id: meal.recipe_id,
    title: meal.title,
    expected: null,
    eaters: meal.planned_meal_eaters,
    components: meal.planned_components,
    portions: meal.planned_components.flatMap(({ position, portions }) =>
      portions.map((portion) => ({ ...portion, position })),
    ),
  }));
  const { data: answer } = await a
    .rpc("save_plan", { p_meals: meals })
    .throwOnError();
  expect(answer).toBe("saved");
  return meals.map(({ id }) => id);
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
  const [home] = foods.home;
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
  await expect(under(page, "Maybe at home")).toHaveText([rowName(home)]);
  await checkLook(page);
  await checkAmounts(page);
});

test("a tick stays in place, reaches the other phone, and says who is where", async ({
  page,
  secondPhone,
}) => {
  const [veg] = foods.veg;
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  const before = await names(page);
  const amount = await box(page, veg).locator(".left").innerText();
  // Away from the tabs at the bottom: Playwright would scroll before it taps a row behind them.
  await box(page, veg).evaluate((row) =>
    row.scrollIntoView({ block: "center" }),
  );
  const place = await box(page, veg).boundingBox();

  await box(page, veg).click();
  await expect(box(page, veg)).toBeChecked();
  expect(await box(page, veg).boundingBox()).toEqual(place);
  await expect(box(page, veg).locator(".left")).toHaveText(amount);
  await expect(box(page, veg).locator(".note")).toHaveText("");

  await expect(box(secondPhone, veg)).toBeChecked();
  await expect(box(secondPhone, veg).locator(".note")).toHaveText("Adult 1");
  const heading = (shop: string) =>
    secondPhone.locator(".heading", { hasText: shop });
  await expect(heading("Safeway")).toHaveText("SafewayAdult 1");
  await expect(heading("Costco")).toHaveText("Costco");
  await expect(page.locator(".heading .small")).toHaveCount(0);
  await checkLook(secondPhone);

  // The next shop: one adult is in one place.
  await box(page, foods.dairy).click();
  await expect(heading("Costco")).toHaveText("CostcoAdult 1");
  await expect(heading("Safeway")).toHaveText("Safeway");
  expect(await names(page)).toEqual(before);
  expect(await names(secondPhone)).toEqual(before);

  // Untick: not bought after all, on both phones and in the kitchen.
  await expect.poll(async () => (await lineOf(veg))?.checked_at).toBeTruthy();
  expect(await stockOf(veg.id)).toBeGreaterThan(0);
  await page.waitForTimeout(600); // later than a double tap
  await box(page, veg).click();
  await expect(box(secondPhone, veg)).not.toBeChecked();
  expect(await stockOf(veg.id)).toBe(0);
});

test("no amount and no row changes when everything is ticked, sent or not", async ({
  page,
  context,
}) => {
  await knownShops();
  await makeList();
  await page.setViewportSize({ width: 360, height: 640 }); // the least room for a name
  await open(page);
  const rows = page.getByRole("checkbox");
  const look = () =>
    rows.evaluateAll((all) =>
      all.map((row) => [
        row.querySelector(".left")?.textContent,
        row.querySelector(".what > span:not(.note)")?.textContent,
        row.querySelector(".under")?.textContent,
        row.getBoundingClientRect().top + scrollY,
      ]),
    );
  const before = await look();
  expect(before.length).toBeGreaterThan(10);
  await context.setOffline(true);
  for (const row of await rows.all()) await row.press("Space");
  await expect(page.getByRole("checkbox", { checked: false })).toHaveCount(0);
  await expect(
    page.locator(".list .note", { hasText: "not sent" }),
  ).toHaveCount(before.length);
  expect(await look()).toEqual(before);
  await context.setOffline(false);
  await expect
    .poll(
      async () => {
        const { data } = await a
          .from("shopping_lines")
          .select("id")
          .is("closed_at", null)
          .not("checked_at", "is", null)
          .throwOnError();
        return data.length;
      },
      { timeout: 20_000 },
    )
    .toBe(before.length);
  await expect(
    page.locator(".list .note", { hasText: "not sent" }),
  ).toHaveCount(0);
  expect(await look()).toEqual(before);
  await page.reload();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(
    before.length,
  );
  expect(await look()).toEqual(before);
});

test("the other adult's name stands beside the shop and moves no row, also on a small phone", async ({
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
  // The longest names of shops, with the least room beside them.
  for (const [shop, food] of [
    ["Whole Foods", foods.meat],
    ["Trader Joe's", foods.dry],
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
    const heading = page.locator(".heading", { hasText: shop });
    await expect(heading.locator(".small")).toHaveText("Adult 2");
    expect(await tops()).toEqual(before);
    for (const width of [360, 375]) {
      await page.setViewportSize({ width, height: 640 });
      const title = await heading.locator("h1").boundingBox();
      const note = await heading.locator(".small").boundingBox();
      if (!title || !note) throw new Error("Not on the page");
      expect(note.x).toBeGreaterThan(title.x + title.width);
      expect(note.y).toBeGreaterThan(title.y);
      expect(note.y + note.height).toBeLessThan(title.y + title.height + 1);
    }
    await page.setViewportSize({ width: 360, height: 640 });
    await checkLook(page);
  }
  // Their name beside a long name of food gives it no second line.
  const { data: rest } = await b
    .from("shopping_lines")
    .select("id, need_g")
    .is("closed_at", null)
    .is("checked_at", null)
    .eq("state", "buy")
    .throwOnError();
  for (const line of rest)
    await b
      .rpc("check_item", {
        p_item_id: line.id ?? "",
        p_checked: true,
        p_bought_g: Number(line.need_g),
      })
      .throwOnError();
  await expect(page.getByRole("checkbox", { checked: false })).toHaveCount(0);
  await expect(page.locator(".list .note", { hasText: "Adult 2" })).toHaveCount(
    await page.getByRole("checkbox").count(),
  );
  expect(await tops()).toEqual(before);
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
  const line = await lineOf(foods.veg[0]);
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
  const note = page.locator(".heading .small");
  await expect(note).toHaveText("Adult 2");
  await visit(hours(2.1)); // ticked long ago without signal, sent only now
  await expect(note).toHaveCount(0);
});

test("two quick taps on a row are one", async ({ page }) => {
  const [veg] = foods.veg;
  await makeList();
  await open(page);
  await doubleTap(page, box(page, veg));
  await expect(box(page, veg)).toBeChecked();
  await expect.poll(async () => (await lineOf(veg))?.checked_at).toBeTruthy();
  await page.waitForTimeout(600);
  await expect(box(page, veg)).toBeChecked();
});

test("a double tap does nothing to what moves under the finger", async ({
  page,
}) => {
  await some(foods.home[1], foods.dry);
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
  const undo = page.getByRole("button", { name: "Undo" });
  const place = await undo.boundingBox();
  await doubleTap(page, undo);
  await expect(maybe).toHaveCount(3);
  const beneath = await page.evaluate(
    ([x = 0, y = 0]) =>
      document.elementFromPoint(x, y)?.closest('[role="checkbox"]') !== null,
    place ? [place.x + place.width / 2, place.y + place.height / 2] : [],
  );
  expect(beneath, "a row lies under the toast").toBe(true);
  await page.waitForTimeout(600);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);

  // Two rows ticked quickly are two ticks.
  await box(page, foods.veg[0]).click();
  await box(page, foods.veg[1]).click();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
});

/** Which meals take which food, as the database says it, in order. */
const usesOn = async (dates: string[]) => {
  const { data } = await a
    .from("planned_uses")
    .select("date, slot, product_id, dish")
    .in("date", dates)
    .throwOnError();
  const place = new Map<string | null, number>(
    SLOTS.map((slot, i) => [slot, i]),
  );
  return data.toSorted(
    (x, y) =>
      (x.date ?? "").localeCompare(y.date ?? "") ||
      (place.get(x.slot) ?? 0) - (place.get(y.slot) ?? 0),
  );
};

test("every item says what it is for, the same before and after the tick and without a signal", async ({
  page,
  secondPhone,
}) => {
  await knownShops();
  await makeList();
  const uses = await usesOn(await plannedDates());
  const { data: lines } = await a
    .from("shopping_lines")
    .select("id, label, product_id")
    .is("closed_at", null)
    .eq("state", "buy")
    .order("label")
    .throwOnError();
  /** Items to buy with the dishes that take them, in order. Nothing of them is at home. */
  const items = lines.map((line) => ({
    ...line,
    dishes: uses
      .filter(({ product_id }) => product_id === line.product_id)
      .map(({ dish }) => dish ?? "?"),
  }));
  const forOne = items.find(({ dishes }) => dishes.length === 1);
  const forTwo = items.find(({ dishes }) => dishes.length === 2);
  const forMore = items.find(({ dishes }) => dishes.length > 2);
  if (!forOne || !forTwo || !forMore)
    throw new Error("No food for one, for two and for more dishes");
  await open(page);
  await open(secondPhone);
  const all = (phone: Page) =>
    phone
      .locator(".row:has(.what)")
      .filter({ has: phone.locator(NAME) })
      .evaluateAll((rows) =>
        rows.map((row) => row.querySelector(".under")?.textContent ?? ""),
      );
  const before = await all(page);
  expect(before.length).toBeGreaterThan(10);
  expect(before.filter((text) => !text)).toEqual([]);
  expect(await all(secondPhone)).toEqual(before);

  const bought = [forOne, forTwo, forMore];
  for (const { label, dishes } of bought) {
    const [first = "", second] = dishes;
    const more = dishes.length - 2;
    const text = await box(page, label).locator(".under").innerText();
    // "Tacos Thu, Chili Sat and 2 more"
    const said = [first, second]
      .flatMap((dish) => (dish ? [`${RegExp.escape(dish)} \\S+`] : []))
      .join(", ");
    expect(text.replaceAll("\u00a0", " ")).toMatch(
      new RegExp(
        `^${said}${more > 0 ? ` and ${more} more` : ""}(, fine without it)?$`,
      ),
    );
  }

  for (const { label } of bought) await box(page, label).click();
  for (const phone of [page, secondPhone]) {
    for (const { label } of bought)
      await expect(box(phone, label)).toBeChecked();
    expect(await all(phone)).toEqual(before);
  }
  await expect
    .poll(async () => (await lineOf(forMore.label))?.checked_at)
    .toBeTruthy();
  await page.reload();
  await expect(box(page, forMore.label)).toBeChecked();
  expect(await all(page)).toEqual(before);

  // In the basement of the shop: the list that the phone has kept.
  await page.route("**/rest/v1/**", (route) => route.abort());
  await page.reload();
  await expect(box(page, forMore.label)).toBeChecked();
  expect(await all(page)).toEqual(before);

  // What somebody types is for whatever they want it for.
  await page.getByLabel("Add something").fill("Candles");
  await page.getByLabel("Add something").press("Enter");
  await expect(box(page, "Candles")).toBeVisible();
  await expect(box(page, "Candles").locator(".under")).toHaveCount(0);
});

test("not there: another dish for the meal, and the item leaves the list", async ({
  page,
}) => {
  const last = (await plannedDates()).at(-1) ?? "";
  const day = addDays(last, 7);
  try {
    await copyMeals(foods.once.day, day);
    await knownShops();
    await makeList([day]);
    const uses = await usesOn([day]);
    const { data: lines } = await a
      .from("shopping_lines")
      .select("id, product_id, label, need_g")
      .is("closed_at", null)
      .eq("state", "buy")
      .order("need_g", { ascending: false })
      .throwOnError();
    const usesOf = (id: string | null) =>
      uses.filter(({ product_id }) => product_id === id);
    const wanted = lines.find((line) => usesOf(line.product_id).length === 1);
    const [meal] = usesOf(wanted?.product_id ?? null);
    if (!wanted || !meal?.dish)
      throw new Error("No food that one meal of the day needs");
    const { data: takers } = await a
      .from("recipe_ingredients")
      .select("recipe_components(recipes(title, short_title))")
      .eq("product_id", wanted.product_id ?? "")
      .throwOnError();
    const dishesWithIt = takers.flatMap(({ recipe_components: part }) => [
      part.recipes.title,
      part.recipes.short_title,
    ]);

    await open(page);
    const row = box(page, wanted.label);
    await expect(row.locator(".under")).toContainText(meal.dish);
    const section = page.locator("section", { has: row });
    const inShop = await section.getByRole("checkbox").count();
    await section.getByRole("button", { name: "Something not there?" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(NAME)).toHaveCount(inShop);
    await checkLook(page);
    await button(page, wanted.label).click();

    await expect(
      dialog.getByRole("heading", { name: "What it is for" }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Change$/ })).toHaveCount(
      1,
    );
    await checkLook(page);
    await dialog.getByRole("button", { name: /Change$/ }).click();

    const dishes = dialog.getByRole("radio", { checked: false });
    await expect(dishes.first()).toBeVisible();
    await expect(dialog.getByRole("radio", { checked: true })).toContainText(
      meal.dish,
    );
    const offered = await dishes
      .locator(".what")
      .evaluateAll((all) =>
        all.map((what) => what.firstChild?.textContent ?? ""),
      );
    const other = offered.findIndex((name) => !dishesWithIt.includes(name));
    expect(other).toBeGreaterThanOrEqual(0);
    await dishes.nth(other).click();
    await expect.poll(() => lineOf(wanted.label)).toBeNull();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(row).toHaveCount(0);
  } finally {
    await a.from("planned_meals").delete().eq("date", day).throwOnError();
  }
});

test("what is in the cart is not asked about, and a typed item has no meals", async ({
  page,
}) => {
  const { once } = foods;
  await makeList([once.day]);
  await open(page);
  await page.getByLabel("Add something").fill("Candles");
  await page.getByLabel("Add something").press("Enter");
  await expect(box(page, "Candles")).toBeVisible();
  await box(page, once).click();
  await expect(box(page, once)).toBeChecked();
  const still = await page.getByRole("checkbox", { checked: false }).count();
  await page.getByRole("button", { name: "Something not there?" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(NAME)).toHaveCount(still);
  await expect(dialog.locator(NAME, { hasText: rowName(once) })).toHaveCount(0);
  await button(page, "Candles").click();
  await expect(
    dialog.getByRole("button", { name: "Remove from the list" }),
  ).toBeVisible();
  await expect(dialog.getByText("What it is for")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remove from the list" }).click();
  await expect(box(page, "Candles")).toHaveCount(0);
});

test("Edit moves an item to another shop, and only that item", async ({
  page,
  secondPhone,
}) => {
  const { dairy } = foods;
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
  await button(page, dairy).click();
  await checkLook(page);
  await page.getByRole("radio", { name: "Costco" }).click();
  await expect(page.getByRole("radio", { name: "Costco" })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  for (const phone of [page, secondPhone]) {
    await expect(under(phone, "Costco")).toHaveText([rowName(dairy)]);
    expect(await under(phone, "Whole Foods").allInnerTexts()).toEqual(
      before.filter((name) => !rowName(dairy).test(name)),
    );
  }
  // The next list remembers.
  const old = await lineOf(dairy);
  await a.rpc("close_shopping_list", { p_list_id: old?.list_id ?? "" });
  await makeList();
  await expect(under(page, "Costco")).toContainText([rowName(dairy)]);
  expect((await lineOf(dairy))?.is_suggested_store).toBe(false);
});

test("I already have this, Buy, and their Undo", async ({ page }) => {
  const {
    home: [home],
    meat,
  } = foods;
  await makeList();
  await open(page);
  const stock = await stockOf(home.id);

  await button(page, home).click();
  await expect(page.getByText(`${home.name}: on the list`)).toBeVisible();
  await expect(box(page, home)).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(button(page, home)).toBeVisible();
  await expect.poll(async () => (await lineOf(home))?.state).toBe("check");
  expect(await stockOf(home.id)).toBe(stock);

  await page.getByRole("button", { name: "Edit" }).click();
  await button(page, meat).click();
  await page.getByRole("button", { name: "I already have this" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`${meat.name}: at home`)).toBeVisible();
  await expect(box(page, meat)).toHaveCount(0);
  await expect.poll(async () => (await lineOf(meat)) === null).toBe(true);
  expect(await stockOf(meat.id)).not.toBe("none");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(page, meat)).toBeVisible();
  await expect.poll(async () => (await lineOf(meat))?.state).toBe("buy");
  expect(await stockOf(meat.id)).toBe("none");
  await expect(box(page, meat)).toHaveCount(1);
});

test('nobody said how much a recipe takes: no amount, or the other dish\'s with "or more"', async ({
  page,
}) => {
  const { meat } = foods;
  await makeList();
  const { data: uses } = await a
    .from("recipe_ingredients")
    .select("component_id, position, product_id, grams, quantity, unit")
    .not("grams", "is", null)
    .throwOnError();
  const { data: lines } = await a
    .from("shopping_lines")
    .select("product_id, label")
    .is("closed_at", null)
    .eq("state", "buy")
    .eq("aisle", "produce")
    .throwOnError();
  const { data: planned } = await a
    .from("planned_meals")
    .select("planned_components(recipe_component_id)")
    .in("date", await plannedDates())
    .neq("status", "cancelled")
    .throwOnError();
  const inPlan = new Set(
    planned.flatMap((meal) =>
      meal.planned_components.map((part) => part.recipe_component_id),
    ),
  );
  const usesOf = (id: string | null) =>
    uses.filter(({ product_id }) => product_id === id);
  const plannedUsesOf = (id: string | null) =>
    usesOf(id).filter(({ component_id }) => inPlan.has(component_id));
  const shared = lines.find(
    (line) => plannedUsesOf(line.product_id).length > 1,
  );
  const [oneOfTwo] = plannedUsesOf(shared?.product_id ?? null);
  if (!shared || !oneOfTwo)
    throw new Error("No vegetable in two planned dishes");
  const asked = [...usesOf(meat.id), oneOfTwo];
  const write = async (
    { component_id, position }: (typeof uses)[number],
    amount: {
      grams: number | null;
      quantity: number | null;
      unit: string;
      amount_open: boolean;
    },
  ) =>
    a
      .from("recipe_ingredients")
      .update(amount)
      .match({ component_id, position })
      .throwOnError();
  try {
    for (const use of asked)
      await write(use, {
        grams: null,
        quantity: null,
        unit: "to_taste",
        amount_open: true,
      });
    await a.rpc("sync_shopping_list").throwOnError();
    await open(page);
    const left = (what: Food | string) => box(page, what).locator(".left");
    await expect(left(meat)).toHaveText("");
    await expect(box(page, meat)).not.toContainText("or more");
    await expect(left(shared.label)).not.toHaveText("");
    await expect(box(page, shared.label)).toContainText("or more");
    await checkLook(page);

    await box(page, meat).click();
    await expect(box(page, meat)).toBeChecked();
    await expect(left(meat)).toHaveText("");
    await expect(page.getByText(/freeze the rest/i)).toHaveCount(0);
    await expect.poll(() => stockOf(meat.id)).not.toBe("none");
    await page.waitForTimeout(600); // sooner it is a double tap, and that is one
    await box(page, meat).click();
    await expect.poll(() => stockOf(meat.id)).toBe("none");

    await page.getByRole("button", { name: "Edit" }).click();
    await button(page, meat).click();
    await page.getByRole("button", { name: "I already have this" }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await expect.poll(async () => (await lineOf(meat)) === null).toBe(true);
    await expect(box(page, meat)).toHaveCount(0);
  } finally {
    for (const use of asked) {
      const { grams, quantity, unit } = use;
      await write(use, { grams, quantity, unit, amount_open: false });
    }
  }
});

test("hand-written things: added, removed, undone, and taken to the next list", async ({
  page,
  secondPhone,
}) => {
  // Something to type that stands with the meat and that the household does not know yet.
  const { data: known } = await a.from("products").select("name");
  const typed =
    ["Kielbasa", "Salami", "Lamb"].find(
      (word) => !known?.some(({ name }) => name.includes(word)),
    ) ?? "";
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  const add = async (text: string) => {
    await page.getByLabel("Add something").fill(text);
    await page.getByLabel("Add something").press("Enter");
  };
  await add("2 rolls paper towels");
  await expect(box(page, "Paper towels")).toBeVisible();
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(box(secondPhone, "Paper towels").locator(".left")).toHaveText(
    "2 rolls",
  );
  await add(typed.toLowerCase());
  await expect(under(secondPhone, "Whole Foods")).toContainText([typed]);
  await add("Paper Towels");
  await expect(
    page.getByText("Paper Towels: already on the list"),
  ).toBeVisible();
  await add("1 paper towel");
  await expect(
    page.getByText("Paper towel: already on the list"),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: /paper towels/i }),
  ).toHaveCount(1);

  await page.getByRole("button", { name: "Edit" }).click();
  await button(page, typed).click();
  await expect(
    page.getByRole("button", { name: "I already have this" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Remove from the list" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(box(secondPhone, typed)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(secondPhone, typed)).toBeVisible();

  await box(page, typed).click();
  await expect(box(secondPhone, typed)).toBeChecked();
  // A command, like "Edit": the same size and color.
  const look = (name: string) =>
    page.getByRole("button", { name }).evaluate((command) => {
      const { color, fontSize, fontWeight } = getComputedStyle(command);
      return { color, fontSize, fontWeight };
    });
  expect(await look("Finish this list")).toEqual(await look("Edit"));
  await page.getByRole("button", { name: "Finish this list" }).click();
  await expect(page.getByText("No shopping list")).toBeVisible();
  await expect(secondPhone.getByText("No shopping list")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(page, typed)).toBeChecked();
  await expect(box(secondPhone, typed)).toBeChecked();

  await page.getByRole("button", { name: "Finish this list" }).click();
  await page.getByRole("button", { name: "Make a list" }).click();
  await expect(box(page, "Paper towels").locator(".left")).toHaveText(
    "2 rolls",
  );
  await expect(box(page, typed)).toHaveCount(0);
});

test("the page stands still while things are typed; the last one comes into view once, when the field is left", async ({
  page,
}) => {
  await knownShops();
  await some(foods.home[1]);
  await makeList();
  await page.setViewportSize({ width: 375, height: 560 });
  await open(page);
  const field = page.getByLabel("Add something");
  const add = async (text: string) => {
    await field.pressSequentially(text);
    await field.press("Enter");
    await expect(box(page, text)).toHaveCount(1);
  };
  /** In the middle of its row lies the row itself: no tab, no message. */
  const isInView = (text: string) =>
    box(page, text).evaluate((row) => {
      const { left, top, width, height } = row.getBoundingClientRect();
      const there = document.elementFromPoint(
        left + width / 2,
        top + height / 2,
      );
      return row.contains(there);
    });
  const scrolled = () => page.evaluate(() => scrollY);
  const farthest = () =>
    page.evaluate(() => Number(document.documentElement.dataset.farthest ?? 0));
  await page.evaluate(() => {
    const { dataset } = document.documentElement;
    addEventListener("scroll", () => {
      dataset.farthest = String(Math.max(Number(dataset.farthest), scrollY));
    });
    dataset.farthest = "0";
  });

  // Its shop stands last, far below the field.
  await page.getByRole("button", { name: /Buy$/ }).first().click();
  await expect(page.locator(".toast")).toBeVisible(); // it would lie over the new row
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    document.documentElement.dataset.farthest = "0";
  });
  await add("Matches");
  await add("Candles");
  await expect(field).toBeFocused();
  await page.waitForTimeout(500);
  expect(await farthest()).toBe(0);
  expect(await isInView("Candles")).toBe(false);
  await field.blur();
  await expect.poll(() => isInView("Candles")).toBe(true);
  expect(await scrolled()).toBeGreaterThan(100);
  await expect(page.locator(".toast")).toHaveCount(0);

  // Once is enough: from now on the page stays where the finger moves it.
  await page.evaluate(() => scrollTo(0, 0));
  await field.click();
  await field.blur();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(button(page, "Candles")).toHaveCount(1);
  await page.waitForTimeout(600); // later than a double tap
  await page.getByRole("button", { name: "Done" }).click();
  await expect(box(page, "Candles")).toHaveCount(1);
  expect(await scrolled()).toBe(0);

  // Left by a tap on a row: that row is ticked, and it stays under the finger.
  await add("Napkins");
  await page.waitForTimeout(600);
  const first = page.getByRole("checkbox").first();
  const before = await first.boundingBox();
  await first.click();
  await expect(first).toBeChecked();
  await page.waitForTimeout(300);
  expect(await first.boundingBox()).toEqual(before);
});

test("what was added is in view anyway: nothing moves", async ({ page }) => {
  await knownShops();
  await makeList([]);
  await page.setViewportSize({ width: 375, height: 320 });
  await open(page);
  const field = page.getByLabel("Add something");
  for (const text of ["Batteries", "Candles"]) {
    await field.fill(text);
    await field.press("Enter");
    await expect(box(page, text)).toBeInViewport();
  }
  await page.evaluate(() => scrollTo(0, 10));
  await field.blur();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBe(10);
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
  for (const i of dates.keys()) if (i !== 1) await days.nth(i).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("No days")).toBeVisible();
  await expect(page.getByText("Nothing to buy")).toBeVisible();
  await checkLook(page);
});

test("a plan that needs more reopens a ticked row, and an untick goes back to what was bought", async ({
  page,
}) => {
  const { grows } = foods;
  await makeList([grows.day]);
  const part = Number((await lineOf(grows))?.need_g);
  await open(page);
  const row = box(page, grows);
  await row.click();
  await expect.poll(() => stockOf(grows.id)).toBe(part);

  await makeList();
  const all = Number((await lineOf(grows))?.need_g);
  expect(all).toBeGreaterThan(part * 1.1);
  await expect(row).not.toBeChecked();
  await expect(row.locator(".note")).toHaveText("more");
  await expect(row.locator(".left")).toHaveText(/\d/);
  await checkLook(page);
  await row.click();
  await expect(row).toBeChecked();
  await expect.poll(() => stockOf(grows.id)).toBe(all);
  await page.waitForTimeout(600);
  await row.click();
  await expect(row).not.toBeChecked();
  await expect.poll(() => stockOf(grows.id)).toBe(part);
});

test("a canceled meal: what was bought for it stands apart", async ({
  page,
}) => {
  const { once } = foods;
  await makeList();
  const line = await lineOf(once);
  await b
    .rpc("check_item", {
      p_item_id: line?.id ?? "",
      p_checked: true,
      p_bought_g: line?.need_g,
    })
    .throwOnError();
  await makeList((await plannedDates()).filter((date) => date !== once.day));
  await open(page);
  await expect(under(page, "Bought, not needed now")).toHaveText([
    rowName(once),
  ]);
  await expect(box(page, once)).toHaveCount(0);
  await checkLook(page);
});

test("days that leave the plan again: their food goes, what was bought stays bought", async ({
  page,
}) => {
  const [from = ""] = await plannedDates();
  const day = addDays((await plannedDates()).at(-1) ?? from, 7);
  const id = await copyMeals(foods.grows.day, day);
  try {
    await makeList([day]);
    const { data: lines } = await a
      .from("shopping_lines")
      .select("id, label, product_id, need_g")
      .is("closed_at", null)
      .eq("state", "buy")
      .throwOnError();
    expect(lines.length).toBeGreaterThan(1);
    const [bought] = lines;
    const grams = Number(bought?.need_g);
    await tick(b, bought?.id ?? "", grams);
    await open(page);
    await expect(page.getByRole("checkbox")).toHaveCount(lines.length);

    const { data: meals } = await a
      .from("planned_meals")
      .select("id, recipe_id, title, date, slot")
      .in("id", id)
      .throwOnError();
    const { data: answer } = await b
      .rpc("remove_meals", { p_meals: meals })
      .throwOnError();
    expect(answer).toBe("removed");
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(under(page, "Bought, not needed now")).toHaveText([
      rowName(bought?.label ?? ""),
    ]);
    await expect(page.getByText("No days")).toBeVisible();
    expect(await stockOf(bought?.product_id ?? "")).toBe(grams);
  } finally {
    await a.from("planned_meals").delete().in("id", id).throwOnError();
  }
});

test("a pack much bigger than needed: freeze the rest", async ({ page }) => {
  const { meat } = foods;
  await a
    .from("product_stores")
    .insert({
      product_id: meat.id,
      store_id: shopId("Costco"),
      pack_g: 5000,
    })
    .throwOnError();
  await makeList();
  const need = Number((await lineOf(meat))?.need_g);
  await open(page);
  await box(page, meat).click();
  const places = () => placesOf(meat.id);
  const says = (text: string) =>
    expect(page.locator(".toast span")).toHaveText(`${meat.name}: ${text}`);
  await says("freeze the rest?");
  await checkLook(page);
  await expect.poll(places).toEqual({ [meat.location]: 5000 });
  const freeze = page.getByRole("button", { name: "Freeze", exact: true });
  await freeze.click();
  await says("in the freezer");
  await checkLook(page);
  const apart = { [meat.location]: need, freezer: 5000 - need };
  await expect.poll(places).toEqual(apart);

  // Undo: all of it is where it was.
  await page.waitForTimeout(600); // later than a double tap
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(places).toEqual({ [meat.location]: 5000 });
  await expect(box(page, meat)).toBeChecked();

  // Refused if the other adult counted it meanwhile.
  await box(page, meat).click();
  await expect.poll(places).toEqual({ [meat.location]: 0 });
  await page.waitForTimeout(600);
  await box(page, meat).click();
  await freeze.click();
  await expect.poll(places).toEqual(apart);
  await b
    .rpc("set_stock", {
      p: [{ product_id: meat.id, location: "freezer", amount: 900, unit: "g" }],
    })
    .throwOnError();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Undo" }).click();
  await says("changed since then");
  expect(await places()).toEqual({ ...apart, freezer: 900 });
  await expect(box(page, meat)).toBeChecked();
});

test("an untick takes back what was frozen, too", async ({ page }) => {
  const { meat } = foods;
  await a
    .from("product_stores")
    .insert({
      product_id: meat.id,
      store_id: shopId("Costco"),
      pack_g: 5000,
    })
    .throwOnError();
  await makeList();
  await open(page);
  const places = () => placesOf(meat.id);
  const toast = page.locator(".toast");
  // Not bought after all: there is no rest to ask about.
  await box(page, meat).click();
  await expect(toast).toContainText("freeze the rest?");
  await page.waitForTimeout(600); // sooner it is a double tap, and that is one
  await box(page, meat).click();
  await expect(toast).toHaveCount(0);
  await page.waitForTimeout(600);

  await box(page, meat).click();
  await page.getByRole("button", { name: "Freeze", exact: true }).click();
  await expect
    .poll(async () => (await places()).freezer ?? 0)
    .toBeGreaterThan(0);
  await expect(toast).toContainText("in the freezer");
  await box(page, meat).click();
  await expect(toast).toHaveCount(0);
  await expect.poll(places).toEqual({ [meat.location]: 0, freezer: 0 });
});

/* ---------- no signal ---------- */

test("ticks without signal show at once, wait, and are sent in order", async ({
  page,
  context,
  secondPhone,
}) => {
  const [veg, other] = foods.veg;
  await knownShops();
  await makeList();
  await open(page);
  await open(secondPhone);
  await context.setOffline(true);
  await box(page, veg).click();
  await expect(box(page, veg)).toBeChecked();
  await expect(page.getByText("No signal. 1 tick waiting.")).toBeVisible();
  await box(page, other).click();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();
  await expect(box(page, other).locator(".note")).toHaveText("not sent");
  await checkLook(page);
  // Changed their mind: the last tap counts.
  await page.waitForTimeout(600);
  await box(page, veg).click();
  await expect(box(page, veg)).not.toBeChecked();
  await expect(page.getByText("No signal. 3 ticks waiting.")).toBeVisible();
  await expect(box(secondPhone, other)).not.toBeChecked();

  await context.setOffline(false);
  await expect(page.getByText(/No signal/)).toHaveCount(0);
  await expect(box(secondPhone, other)).toBeChecked();
  await expect(box(page, other).locator(".note")).toHaveText("");
  await expect(box(secondPhone, veg)).not.toBeChecked();
  expect(await stockOf(veg.id)).toBe(0);
});

test("no message covers the line about the signal, and the line moves no row", async ({
  page,
  context,
}) => {
  await some(foods.home[1]);
  await makeList();
  await open(page);
  const top = () =>
    page
      .locator(".row")
      .first()
      .evaluate((row) => row.getBoundingClientRect().top + scrollY);
  const before = await top();
  await context.setOffline(true);
  const line = page.getByText(/^No signal\. /);
  /** Every corner of the line is the line itself. */
  const isFree = () =>
    line.evaluate((e) => {
      const { left, right, top, bottom } = e.getBoundingClientRect();
      return [left + 1, right - 1].every((x) =>
        [top + 1, bottom - 1].every(
          (y) => document.elementFromPoint(x, y) === e,
        ),
      );
    });
  await page.getByRole("button", { name: /Buy$/ }).first().click();
  await expect(line).toHaveText("No signal. 1 change waiting.");
  await expect(page.locator(".toast")).toBeVisible();
  expect(await isFree()).toBe(true);
  await page.evaluate(() => scrollTo(0, 0));
  expect(await top()).toBe(before);
  expect(await isFree()).toBe(true);

  await page.getByRole("button", { name: "Finish this list" }).click();
  await expect(line).toHaveText("No signal. 2 changes waiting.");
  await expect(page.locator(".toast")).toBeVisible();
  expect(await isFree()).toBe(true);
  await context.setOffline(false);
  await expect(line).toHaveCount(0);
});

test("a phone that says it is online but reaches nothing keeps its ticks, also through a reload", async ({
  page,
}) => {
  const {
    veg: [veg],
    dairy,
  } = foods;
  await makeList();
  await open(page);
  await expect(box(page, veg)).toBeVisible();
  await page.route("**/rest/v1/**", (route) => route.abort());
  await box(page, veg).click();
  await box(page, dairy).click();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();

  // To another tab and back.
  await page.getByRole("link", { name: "At home" }).click();
  await expect(page).toHaveURL(/\/home/);
  await page.getByRole("link", { name: "Shopping" }).click();
  await expect(box(page, veg)).toBeChecked();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();

  await page.reload();
  await expect(box(page, veg)).toBeChecked();
  await expect(box(page, dairy)).toBeChecked();
  await expect(page.getByText("No signal. 2 ticks waiting.")).toBeVisible();
  expect((await lineOf(veg))?.checked_at).toBeNull();

  // Sent from any page, once there is signal.
  await page.goto("/recipes");
  await page.unroute("**/rest/v1/**");
  await expect
    .poll(async () => (await lineOf(dairy))?.checked_at, { timeout: 15_000 })
    .toBeTruthy();
  expect((await lineOf(veg))?.checked_at).toBeTruthy();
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
  const { dry } = foods;
  await makeList();
  await open(page);
  let calls = 0;
  await page.route("**/rpc/check_item", async (route) => {
    calls++;
    if (calls > 2) return route.continue();
    await route.fetch(); // the database gets it
    await route.abort(); // the phone never hears back
  });
  await box(page, dry).click();
  await expect.poll(() => calls, { timeout: 15_000 }).toBeGreaterThan(2);
  await expect(page.getByText(/No signal/)).toHaveCount(0);
  await expect(box(page, dry)).toBeChecked();
  const line = await lineOf(dry);
  expect(await stockOf(dry.id)).toBe(Number(line?.bought_g));
  expect(Number(line?.bought_g)).toBeLessThan(
    Number(line?.need_g) + Number(line?.pack_g ?? 1),
  );
});

test("every change whose answer got lost is sent again and happens once", async ({
  page,
}) => {
  const {
    home: [home],
    meat,
  } = foods;
  test.setTimeout(90_000);
  await knownShops();
  await a
    .from("product_stores")
    .upsert({
      product_id: meat.id,
      store_id: shopId("Whole Foods"),
      pack_g: 5000,
    })
    .throwOnError();
  await makeList();
  await open(page);
  const homeAtFirst = await stockOf(home.id);
  const seen = new Map<string, number>();
  // The changes of the list, and not what the page calls to read or when it is opened.
  const changesOfTheList =
    /\/rpc\/(\w+_item|undo_answer|answer_check|\w+_shopping_list)$/;
  await page.route(changesOfTheList, async (route) => {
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

  await button(page, home).click();
  await sent(1);
  expect((await lineOf(home))?.state).toBe("buy");
  expect(await stockOf(home.id)).toBe(0);
  await undo.click();
  await sent(1);
  expect((await lineOf(home))?.state).toBe("check");
  expect(await stockOf(home.id)).toBe(homeAtFirst);

  await page.getByRole("button", { name: "Edit" }).click();
  await button(page, meat).click();
  await page.getByRole("radio", { name: "Costco" }).click();
  await sent(1);
  expect((await lineOf(meat))?.store_id).toBe(shopId("Costco"));
  await page.getByRole("radio", { name: "Whole Foods" }).click();
  await sent(1);
  await page.getByRole("button", { name: "I already have this" }).click();
  await sent(1);
  expect(await lineOf(meat)).toBeNull();
  await undo.click();
  await sent(1);
  expect((await lineOf(meat))?.state).toBe("buy");
  expect(await stockOf(meat.id)).toBe("none");
  await page.getByRole("button", { name: "Done" }).click();

  const need = Number((await lineOf(meat))?.need_g);
  await box(page, meat).click();
  await page.getByRole("button", { name: "Freeze", exact: true }).click();
  await sent(2);
  expect(await placesOf(meat.id)).toEqual({
    [meat.location]: need,
    freezer: 5000 - need,
  });
  await undo.click();
  await sent(1);
  expect(await placesOf(meat.id)).toEqual({ [meat.location]: 5000 });

  await page.getByLabel("Add something").fill("Candles");
  await page.getByLabel("Add something").press("Enter");
  await sent(1);
  await expect(box(page, "Candles")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit" }).click();
  await button(page, "Candles").click();
  await page.getByRole("button", { name: "Remove from the list" }).click();
  await sent(1);
  expect(await lineOf("Candles")).toBeNull();
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Finish this list" }).click();
  await sent(1);
  await expect(page.getByText("No shopping list")).toBeVisible();
  await undo.click();
  await sent(1);
  await expect(box(page, meat)).toBeChecked();
  expect(await stockOf(meat.id)).toBe(5000);
  const { data: lists } = await a
    .from("shopping_lists")
    .select("closed_at")
    .throwOnError();
  expect(lists).toEqual([{ closed_at: null }]);
});

test("the plan grows while a tick waits for its answer: the tick buys what the phone showed, once", async ({
  page,
}) => {
  const { grows } = foods;
  await makeList([grows.day]);
  const part = Number((await lineOf(grows))?.need_g);
  await open(page);
  let calls = 0;
  await page.route("**/rpc/check_item", async (route) => {
    calls++;
    if (calls > 1) return route.continue();
    await route.fetch(); // the database gets it
    await makeList(); // the other phone adds days
    await route.abort(); // this phone never hears back and sends it again
  });
  await box(page, grows).click();
  await expect(box(page, grows).locator(".note")).toHaveText("more", {
    timeout: 15_000,
  });
  expect(calls).toBe(2);
  expect(await stockOf(grows.id)).toBe(part);
});

for (const [what, says] of [
  ["counted it", "changed since then"],
  ["bought it", "already bought"],
] as const)
  test(`Undo is refused when the other adult ${what} meanwhile`, async ({
    page,
  }) => {
    const [home] = foods.home;
    await makeList();
    await open(page);
    await button(page, home).click();
    await expect.poll(() => stockOf(home.id)).toBe(0);
    const line = await lineOf(home);
    if (what === "bought it")
      await tick(b, line?.id ?? "", Number(line?.need_g));
    else
      await b
        .rpc("set_stock", {
          p: [
            {
              product_id: home.id,
              location: home.location,
              amount: 40,
              unit: "g",
            },
          ],
        })
        .throwOnError();
    const theirs = await stockOf(home.id);
    expect(theirs).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText(`${home.name}: ${says}`)).toBeVisible();
    await expect(box(page, home)).toBeVisible();
    expect(await stockOf(home.id)).toBe(theirs);
  });

test("Undo still works after the page was loaded again before it was sent", async ({
  page,
}) => {
  const [home] = foods.home;
  await makeList();
  await open(page);
  const homeAtFirst = await stockOf(home.id);
  await button(page, home).click();
  await expect.poll(() => stockOf(home.id)).toBe(0);
  await page.route("**/rest/v1/**", (route) => route.abort());
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("No signal. 1 change waiting.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No signal. 1 change waiting.")).toBeVisible();
  await expect(under(page, "Maybe at home")).toHaveText([rowName(home)]);
  await page.unroute("**/rest/v1/**");
  await expect
    .poll(() => stockOf(home.id), { timeout: 15_000 })
    .toBe(homeAtFirst);
  expect((await lineOf(home))?.state).toBe("check");
});

test("a refused tick reopens the row and says so", async ({ page }) => {
  const [veg] = foods.veg;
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
  await box(page, veg).click();
  await expect(page.getByText(`${veg.name}: not saved`)).toBeVisible();
  await expect(box(page, veg)).not.toBeChecked();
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
  const {
    veg: [veg, other, third],
    dry,
    dairy,
    meat,
  } = foods;
  test.setTimeout(30_000 + LOST_ROUNDS * 10_000);
  await knownShops();
  for (let round = 0; round < LOST_ROUNDS; round++) {
    await makeList();
    await open(page);
    await open(secondPhone);
    const mine = [veg, other, dry, dairy];
    const theirs = [dairy, dry, meat, third];
    await context.setOffline(true);
    for (const name of mine) await box(page, name).click();
    for (const name of theirs) await box(secondPhone, name).click();
    await expect(page.getByText("No signal. 4 ticks waiting.")).toBeVisible();
    await expect(box(secondPhone, third)).toBeChecked();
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
  await expect(page.getByText("No connection")).toBeVisible({
    timeout: 15_000,
  });
  await checkLook(page);
  await page.unroute("**/rest/v1/shopping*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(box(page, foods.veg[0])).toBeVisible();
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
  const { grows } = foods;
  for (let round = 0; round < ROUNDS; round++) {
    await makeList([grows.day]);
    const line = await lineOf(grows);
    const need = Number(line?.need_g);
    await Promise.all([
      tick(a, line?.id ?? "", need),
      b.rpc("create_shopping_list", { p_dates: dates }).throwOnError(),
    ]);
    // The tick that waited for signal arrives again, after the list has grown.
    await tick(a, line?.id ?? "", need);
    expect(await stockOf(grows.id)).toBe(need);
    const after = await lineOf(grows);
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
  await tick(a, item, 0);
  const there = await stockOf(product);
  expect(there).not.toBe("none");
  await tick(a, item, 0, false);
  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all([tick(a, item, 0), tick(b, item, 0), tick(a, item, 0)]);
    expect(await stockOf(product)).toBe(there);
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

const emptyTest = signedInTest("empty", { food: false });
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
