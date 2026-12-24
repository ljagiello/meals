// The same app on a laptop: columns side by side, one line of links at the top, sheets from the right. What it does is tested at phone size.
import type { Locator, Page } from "@playwright/test";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

const test = signedInTest("wide");
const LAPTOP = { width: 1440, height: 860 };
test.use({ viewport: LAPTOP, isMobile: false, hasTouch: false });

const TOP_LINE = [
  "Meals",
  "Shopping",
  "At home",
  "Recipes",
  "Nutrition",
  "Earlier meals",
  "Household",
];
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
/** Where somebody can read exactly this. */
const words = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });
const place = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("It cannot be seen");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
};
const tonight = (page: Page) => page.getByRole("region", { name: "Tonight" });
const openDish = async (page: Page) => {
  await page.goto("/");
  await tonight(page).getByRole("link", { name: "Cook" }).click();
  await expect(page.getByRole("region", { name: "Steps" })).toBeVisible();
};
const openList = async (page: Page) => {
  await page.goto("/shopping");
  const make = page.getByRole("button", { name: "Make a list" });
  const missing = page.getByRole("button", { name: "Something not there?" });
  await expect(make.or(missing.first())).toBeVisible();
  if (await make.isVisible()) await make.click();
  await expect(missing.first()).toBeVisible();
};

for (const width of [960, 1100, 1280, 1440, 1920])
  test(`every page keeps the look and fits, ${width} px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openList(page);
    for (const name of TOP_LINE) {
      await nav(page).getByRole("link", { name, exact: true }).click();
      await expect(nav(page).locator("[aria-current]")).toHaveText(name);
      await expect(page.locator("main:visible .row").first()).toBeVisible();
      await expect(nav(page).getByRole("link")).toHaveCount(TOP_LINE.length);
      await checkLook(page, { nutrition: name === "Nutrition" });
      // Nothing begins further left than the first word of the top line, and nothing is hidden below that line.
      const first = await place(nav(page).getByRole("link").first());
      const top = await place(nav(page));
      const content = page
        .locator("main:visible")
        .locator("h1:visible, .row:visible, .main:visible")
        .first();
      expect((await place(content)).x).toBeGreaterThanOrEqual(first.x - 1);
      expect((await place(content)).y).toBeGreaterThanOrEqual(top.bottom);
    }
    await openDish(page);
    await checkLook(page);
    await page.getByRole("link", { name: /(Start|Continue) cooking/ }).click();
    await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
    await checkLook(page);
  });

test("a narrow window is the phone's page: three tabs at the bottom, one column", async ({
  page,
}) => {
  await page.setViewportSize({ width: 940, height: 800 });
  await page.goto("/");
  await expect(tonight(page)).toBeVisible();
  await expect(nav(page).getByRole("link")).toHaveCount(3);
  expect((await place(nav(page))).bottom).toBe(800);
  await expect(page.getByRole("link", { name: "Earlier meals" })).toBeVisible();
  // "Breakfast" stands beside each dish, and not once more for a whole line.
  const breakfasts = page.getByRole("button", { name: /, breakfast: / });
  await expect(breakfasts).toHaveCount(await words(page, "breakfast").count());
  await expect(breakfasts.first()).toContainText("breakfast");
  await checkLook(page);
  await page.goto("/recipes");
  await expect(page.getByRole("link", { name: "Back" })).toBeVisible();
  await expect(nav(page)).toBeHidden();
});

test("Meals: days are columns, and breakfast, lunch and dinner are lines", async ({
  page,
}) => {
  await page.goto("/");
  await expect(tonight(page)).toBeVisible();
  const dinners = page.getByRole("button", { name: /, dinner: / });
  const count = await dinners.count();
  expect(count, "today and three more days").toBeGreaterThanOrEqual(4);
  const boxes = await Promise.all(
    Array.from({ length: count }, (_, i) => place(dinners.nth(i))),
  );
  // Once for the whole line. place() refuses a second one.
  const label = await place(words(page, "dinner"));
  for (const [i, box] of boxes.entries()) {
    expect(box.y).toBeCloseTo(label.y, 0);
    expect(box.x).toBeGreaterThan(boxes[i - 1]?.right ?? label.x);
  }
  await expect(dinners.nth(1)).toContainText(/\d+ to buy|all at home/);
});

test("the panel comes from the right, a change shows in the table, and Undo is not covered", async ({
  page,
}) => {
  await page.goto("/");
  // By its label, because an open panel hides the rest of the page from roles.
  const dinner = page.locator('button[aria-label*=", dinner: "]').nth(1);
  const before = await dinner.getAttribute("aria-label");
  await dinner.click();
  const panel = page.getByRole("dialog");
  const other = panel.getByRole("radio", { checked: false }).first();
  await expect(other).toBeVisible();
  await checkLook(page);
  const box = await place(panel);
  expect([box.right, box.y, box.height]).toEqual([
    LAPTOP.width,
    0,
    LAPTOP.height,
  ]);
  await other.click();
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  if (await panel.isVisible())
    expect((await place(undo)).right).toBeLessThan((await place(panel)).x);
  await expect(dinner).not.toHaveAttribute("aria-label", before ?? "");
  await undo.click();
  await expect(dinner).toHaveAttribute("aria-label", before ?? "");
});

test("with the keyboard: Enter opens a meal, Escape closes it, and the same meal has the focus again", async ({
  page,
}) => {
  await page.goto("/");
  const lunch = page.getByRole("button", { name: /, lunch: / }).last();
  await lunch.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(lunch).toBeFocused();
});

test("Shopping: groups stand side by side, and a tick moves nothing", async ({
  page,
}) => {
  await openList(page);
  const titles = page.locator("main:visible .columns h1");
  const [one, two] = [await place(titles.nth(0)), await place(titles.nth(1))];
  expect(two.y).toBeCloseTo(one.y, 0);
  expect(two.x).toBeGreaterThan(one.right);
  const rows = page.locator("main:visible .columns .row");
  const places = async () =>
    rows.evaluateAll((all) =>
      all.map((row) => {
        const { x, y } = row.getBoundingClientRect();
        return [Math.round(x), Math.round(y)];
      }),
    );
  const before = await places();
  const items = page.locator("main:visible").getByRole("checkbox");
  const checks = await items.evaluateAll((all) =>
    all.map((item) => item.ariaChecked),
  );
  const item = items.nth(checks.indexOf("false"));
  await expect(item).not.toBeChecked();
  await item.click();
  await expect(item).toBeChecked();
  expect(await places()).toEqual(before);
  await page.waitForTimeout(600); // a second tap right after the first is taken for a mistake
  await item.click();
  await expect(item).not.toBeChecked();
});

test("a dish: what goes in on the left, the steps on the right, its button in sight; the amounts stay while cooking", async ({
  page,
}) => {
  await openDish(page);
  const ingredients = page.getByRole("region", { name: "Ingredients" });
  const steps = page.getByRole("region", { name: "Steps" });
  expect((await place(steps)).x).toBeGreaterThan(
    (await place(ingredients)).right,
  );
  const cook = page.getByRole("link", { name: /(Start|Continue) cooking/ });
  expect((await place(cook)).bottom).toBeLessThan(LAPTOP.height);
  await cook.click();
  await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
  const amounts = page.getByRole("region", { name: "Ingredients" });
  const first = await amounts.innerText();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(amounts).toBeVisible();
  expect(await amounts.innerText()).toBe(first);
  await expect(nav(page)).toBeHidden();
});

test("photos of food are files here, chosen all at once", async ({ page }) => {
  await page.goto("/home/photos");
  await expect(page.getByText("Choose photos")).toBeVisible();
  await expect(page.getByText("Take a photo")).toBeHidden();
  await expect(page.getByText("Choose from your photos")).toBeHidden();
  await checkLook(page);
});

test("from a dish to its form the title stays in its place", async ({
  page,
}) => {
  await openDish(page);
  const main = page.locator("main:visible");
  const title = main.locator("h1").first();
  const before = await place(title);
  const words = await title.innerText();
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(main.getByText("Cancel")).toBeVisible();
  // A field to type in here, a heading there.
  const field = main.getByRole("textbox", { name: "Title" });
  await expect(field).toHaveValue(words);
  const after = await place(field);
  expect(after.x).toBe(before.x);
  expect(Math.abs(after.y - before.y)).toBeLessThan(6);
  await expect(nav(page)).toBeHidden();
  await checkLook(page);
});
