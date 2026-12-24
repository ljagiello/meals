import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { type ProductInput, RecipeInput } from "../src/domain/drafts";
import { PlannedMealInput } from "../src/domain/plan";
import { mealJson, productJson, recipeJson } from "../src/domain/rpc";
import { newFood } from "../src/features/imports/food-facts";
import type { StoredDraft } from "../src/features/imports/stored-draft";
import { addDays, todayIn } from "../src/lib/dates";
import { type Client, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

// A dish of its own on tonight's dinner of the household "cook": three timed steps, amounts in the texts, and Adult 2 is out.
const test = signedInTest("cook");
const recipesTest = signedInTest("recipes");
const emptyTest = signedInTest("empty", { food: false });

const TITLE = "Creamy snaps with purple rice";
const FOODS = ["Purple rice", "Almond cream", "Sugar snaps", "Ayran"] as const;

let db: Client;
let dish: {
  recipe: string;
  meal: string;
  rice: string;
  ids: Record<(typeof FOODS)[number], string>;
  /** The dish once more on another day, as it is written, for all three. Or the leftovers of a meal. */
  planAgain: (date: string, leftoverOf?: string) => Promise<string>;
};

const save = async (client: Client, food: ProductInput) => {
  await client.rpc("save_product", { p: productJson(food) }).throwOnError();
  return food.id;
};

async function tonight(client: Client, date = todayIn("America/Los_Angeles")) {
  // What an earlier test left behind: the meal, and what was said about it.
  for (const table of ["intake_meals", "planned_meals"] as const)
    await client
      .from(table)
      .delete()
      .eq("date", date)
      .eq("slot", "dinner")
      .throwOnError();
  // By its food: a test can give the dish another title.
  const { data: old } = await client
    .from("recipe_ingredients")
    .select("products!inner(name), recipe_components!inner(recipe_id)")
    .in("products.name", [...FOODS])
    .throwOnError();
  const oldIds = [
    ...new Set(old.map((line) => line.recipe_components.recipe_id)),
  ];
  await client
    .from("planned_meals")
    .delete()
    .in("recipe_id", oldIds)
    .throwOnError();
  await client.from("recipes").delete().in("id", oldIds).throwOnError();
  await client
    .from("products")
    .delete()
    .in("name", [...FOODS])
    .throwOnError();
  const ids: Record<(typeof FOODS)[number], string> = {
    "Purple rice": randomUUID(),
    "Almond cream": randomUUID(),
    "Sugar snaps": randomUUID(),
    Ayran: randomUUID(),
  };
  for (const name of FOODS)
    await save(client, {
      ...newFood({ id: ids[name], name }),
      measures:
        name === "Ayran"
          ? [{ unit: "glass", grams: 250, source: "reference" }]
          : [],
    });
  const recipe = randomUUID();
  const rice = randomUUID();
  const sauce = randomUUID();
  const line = (name: (typeof FOODS)[number], quantity: number) => ({
    productId: ids[name],
    grams: quantity,
    quantity,
    unit: name === "Almond cream" ? "ml" : "g",
    gramsSource: "exact",
    preparation: null,
    optional: false,
  });
  const part = { cookedWeightG: null };
  await client
    .rpc("save_recipe", {
      p: recipeJson(
        RecipeInput.parse({
          id: recipe,
          title: TITLE,
          shortTitle: "Creamy snaps",
          servings: 3,
          totalMinutes: 25,
          slots: ["dinner"],
          tags: [],
          components: [
            {
              ...part,
              id: rice,
              name: "Rice",
              role: "carb",
              ingredients: [line("Purple rice", 300)],
            },
            {
              ...part,
              id: sauce,
              name: "Peas",
              role: "mixed",
              ingredients: [
                line("Almond cream", 400),
                line("Sugar snaps", 200),
              ],
            },
          ],
          steps: [
            {
              title: "Cook the rice",
              text: "Rinse 300 g purple rice. Bring to a boil with 2 cups of water, then cook for 12 minutes.",
              minutes: 12,
            },
            {
              title: "Heat the cream",
              text: "Pour 400 ml almond cream into a wide pan and simmer.",
              minutes: 8,
            },
            {
              title: "Add the peas",
              text: "Stir in the sugar snaps.",
              minutes: 3,
            },
          ],
          sourceType: "manual",
          sourceUrl: null,
          sourceSite: null,
          statedPerServing: [],
          photoId: null,
          importId: null,
        }),
      ),
    })
    .throwOnError();
  const { data: eaters } = await client
    .from("eaters")
    .select("id, name")
    .throwOnError();
  const eater = (name: string) =>
    eaters.find((one) => one.name === name)?.id ?? "";
  const cooked = (
    id: string,
    name: string,
    position: number,
    batchFactor: number,
    cookedG: number,
  ) => ({
    recipeComponentId: id,
    position,
    name,
    role: "mixed",
    batchFactor,
    cookedG,
    cookedGMeasured: false,
    kcal: 100,
    proteinG: 5,
    carbsG: 15,
    fatG: 2,
    fiberG: 1,
    fiberPartial: false,
    missingCount: 0,
  });
  const portion = (position: number, name: string, grams: number) => ({
    position,
    eaterId: eater(name),
    grams,
    isLocked: false,
  });
  const plan = async (
    date: string,
    isTonight: boolean,
    leftoverOf: string | null = null,
  ) => {
    const meal = randomUUID();
    const { data: answer } = await client
      .rpc("save_plan", {
        p_meals: [
          mealJson(
            PlannedMealInput.parse({
              id: meal,
              date,
              slot: "dinner",
              recipeId: recipe,
              title: "Creamy snaps",
              leftoverOf,
              isPinned: false,
              extraServings: 0,
              expected: null,
              eaters: ["Adult 1", "Adult 2", "Teen"].map((name) => ({
                eaterId: eater(name),
                status: isTonight && name === "Adult 2" ? "away" : "eating",
                estimate: null,
              })),
              // Half of the rice, half as much again of the peas.
              components: [
                cooked(rice, "Rice", 0, isTonight ? 0.5 : 1, 450),
                cooked(sauce, "Peas", 1, isTonight ? 1.5 : 1, 900),
              ],
              portions: [
                portion(0, "Adult 1", 150),
                portion(0, "Teen", 300),
                portion(1, "Adult 1", 412),
                portion(1, "Teen", 488),
              ],
              boosters: [
                { eaterId: eater("Teen"), productId: ids.Ayran, grams: 250 },
              ],
            }),
          ),
        ],
      })
      .throwOnError();
    expect(answer).toBe("saved");
    return meal;
  };
  return {
    recipe,
    meal: await plan(date, true),
    rice,
    ids,
    planAgain: (date: string, leftoverOf?: string) =>
      plan(date, false, leftoverOf),
  };
}

test.beforeEach(async ({ context }) => {
  await context.pages(); // the household is filled first
  db ??= (await signIn("cook")).client;
  dish = await tonight(db);
});

/** A sample dish. Which ones there are can change. */
const anotherDish = async (client: Client) =>
  (
    await client
      .from("recipes")
      .select("id, title, short_title")
      .neq("title", TITLE)
      .is("archived_at", null)
      .order("title")
      .limit(1)
      .single()
      .throwOnError()
  ).data;

type Food = (typeof FOODS)[number];
const changeAmount = async (food: Food, grams: number | null) => {
  const { data } = await db
    .from("products")
    .select("id")
    .eq("name", food)
    .single()
    .throwOnError();
  await db
    .from("recipe_ingredients")
    .update({
      quantity: grams,
      grams,
      unit: grams === null ? "to_taste" : "g",
      amount_open: grams === null,
    })
    .eq("product_id", data.id)
    .throwOnError();
};
/** As an import leaves a line that nobody gave an amount. */
const forgetHowMuch = (food: Food) => changeAmount(food, null);

const step = (page: Page, title: string) =>
  page.getByRole("heading", { name: title });
const next = (page: Page) =>
  page.getByRole("button", { name: "Next", exact: true });
/** What is to buy is found by its color; everything else about it is like the other remarks. */
const INK = "rgb(19, 48, 31)";
const SOFT = "rgb(86, 107, 93)";
async function remarkLooks(row: Locator, text: string, color: string) {
  const remark = row.getByText(text, { exact: true });
  await expect(remark).toHaveCSS("color", color);
  await expect(remark).toHaveCSS("font-size", "14px");
  await expect(remark).toHaveCSS("font-weight", "400");
}

// ---- recipes ------------------------------------------------------------------------------------------------------------

test("tonight's dish stands with today's meals and shows the amounts that are cooked tonight", async ({
  page,
}) => {
  await page.goto("/recipes");
  const list = page.locator("main a.row");
  await expect(list.first()).toBeVisible();
  // Before it stand at most today's breakfast and lunch.
  const place = (await list.allTextContents()).findIndex((row) =>
    row.includes("Creamy snaps"),
  );
  expect([0, 1, 2]).toContain(place);
  await checkLook(page);
  const field = page.getByRole("textbox");
  await field.fill("rice crea");
  // The fourth food is the glass beside Teen's plate.
  await expect(list).toHaveText([
    "25 minCreamy snapsAlmond cream, sugar snaps, purple rice4 to buy",
    "rice creaSearch",
  ]);
  await remarkLooks(list.first(), "4 to buy", SOFT); // nearly every dish has something to buy
  await checkLook(page);
  await field.fill("");
  await list.nth(place).click();
  await expect(step(page, TITLE)).toBeVisible();
  const needs = page.getByRole("region", { name: "Ingredients" });
  await expect(page.getByText("25 minutes, for 2 tonight")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "4 to buy Shopping list" }),
  ).toBeVisible();
  await expect(needs.locator(".row")).toHaveText([
    "150 gPurple riceto buy",
    "600 mlAlmond creamto buy",
    "300 gSugar snapsto buy",
    "1 glassAyranfor Teento buy",
  ]);
  const steps = page.getByRole("region", { name: "Steps" }).locator(".what");
  await expect(steps).toHaveText([
    "Rinse 150 g purple rice. Bring to a boil with 1 cup of water, then cook for 12 minutes.",
    "Pour 600 ml almond cream into a wide pan and simmer.",
    "Stir in the sugar snaps.",
  ]);
  const sizes = await steps.evaluateAll((all) =>
    all.map((one) => getComputedStyle(one).fontSize),
  );
  expect(new Set(sizes)).toEqual(new Set(["17px"]));
  await checkLook(page);
  await expect(page.getByRole("link", { name: "Serve" })).toBeVisible();
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(step(page, "Cook the rice")).toBeVisible();
});

test("another day's dish: its own amounts, where it is from, and Plan it", async ({
  page,
}) => {
  await db.from("planned_meals").delete().eq("id", dish.meal).throwOnError();
  await db
    .from("recipes")
    .update({
      source_type: "link",
      source_url: "https://example.com/peas",
      source_site: "example.com",
    })
    .eq("id", dish.recipe)
    .throwOnError();
  const { data: foods } = await db
    .from("products")
    .select("id")
    .in("name", ["Purple rice", "Almond cream", "Sugar snaps"])
    .throwOnError();
  await db
    .rpc("set_stock", {
      p: foods.map(({ id }) => ({
        product_id: id,
        location: "cupboard",
        amount: 2000,
        unit: "g",
      })),
    })
    .throwOnError();
  await page.goto("/recipes");
  const row = page.locator("main a.row", { hasText: "Creamy snaps" });
  await expect(row).toContainText("all at home");
  await remarkLooks(row, "all at home", SOFT);
  // Nobody knows whether it is enough.
  await forgetHowMuch("Sugar snaps");
  await page.reload();
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("all at home");
  await changeAmount("Sugar snaps", 200);
  await page.reload();
  await expect(row).toContainText("all at home");
  await row.click();
  await expect(
    page.getByText("25 minutes, for 3", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("All at home", { exact: true })).toBeVisible();
  await expect(rows(page, "Ingredients")).toHaveText([
    "300 gPurple riceat home",
    "400 mlAlmond creamat home",
    "200 gSugar snapsat home",
  ]);
  await expect(page.getByRole("link", { name: "example.com" })).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Plan it" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkLook(page);
});

/** What is at home of these foods, in grams. */
const putHome = (foods: Partial<Record<Food, number>>) =>
  db
    .rpc("set_stock", {
      p: FOODS.flatMap((name) =>
        foods[name]
          ? [
              {
                product_id: dish.ids[name],
                location: "cupboard",
                amount: foods[name],
                unit: "g",
              },
            ]
          : [],
      ),
    })
    .throwOnError();

test("a dish says what is at home and what to buy, and follows At home without a reload", async ({
  page,
}) => {
  await db
    .from("products")
    .update({ is_staple: true })
    .eq("id", dish.ids["Sugar snaps"])
    .throwOnError();
  await putHome({ "Purple rice": 500, Ayran: 500 });
  await page.goto(`/recipes/${dish.recipe}`);
  const list = rows(page, "Ingredients");
  await expect(list).toHaveText([
    "150 gPurple riceat home",
    "600 mlAlmond creamto buy",
    "300 gSugar snapsmaybe at home",
    "1 glassAyranfor Teenat home",
  ]);
  const summary = page.getByRole("link", { name: "Shopping list" });
  await expect(summary).toHaveText("1 to buy, 2 at home, 1 maybeShopping list");
  await remarkLooks(list.nth(0), "at home", SOFT);
  await remarkLooks(list.nth(1), "to buy", INK);
  await remarkLooks(list.nth(2), "maybe at home", SOFT);
  await checkLook(page);
  await summary.click();
  await expect(page).toHaveURL(/\/shopping$/);
  await page.goBack();

  await putHome({ "Almond cream": 2000, "Sugar snaps": 2000 });
  await expect(page.getByText("All at home", { exact: true })).toBeVisible();
  await expect(list).toHaveText([
    "150 gPurple riceat home",
    "600 mlAlmond creamat home",
    "300 gSugar snapsat home",
    "1 glassAyranfor Teenat home",
  ]);
  await expect(summary).toHaveCount(0);
  await checkLook(page);
});

test("a dish planned twice: the link says for which meal, and what the first one takes is gone", async ({
  page,
}) => {
  const date = addDays(todayIn("America/Los_Angeles"), 20);
  const later = await dish.planAgain(date);
  await putHome({ "Purple rice": 250 });
  const rice = rows(page, "Ingredients").first();
  await page.goto(`/recipes/${dish.recipe}?meal=${later}`);
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(date));
  await expect(
    page.getByText(`25 minutes, for 3 on ${day} ${Number(date.slice(8))}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(rice).toHaveText("300 gPurple riceto buy");
  await expect(page.getByRole("link", { name: "Start cooking" })).toHaveCount(
    0,
  );
  await checkLook(page);
  // It was opened from Meals.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/:3000\/$/);
  // Without a meal, or with one that is gone, it is tonight's.
  for (const which of ["", `?meal=${randomUUID()}`, "?meal=x"]) {
    await page.goto(`/recipes/${dish.recipe}${which}`);
    await expect(page.getByText("25 minutes, for 2 tonight")).toBeVisible();
    await expect(rice).toHaveText("150 gPurple riceat home");
    await expect(
      page.getByRole("link", { name: "Start cooking" }),
    ).toBeVisible();
  }
});

test("the ingredients do not wait for what is at home, and no row moves when it comes", async ({
  page,
}) => {
  const long = "Almond cream from the jar";
  const rename = (name: string) =>
    db
      .from("products")
      .update({ name, is_staple: true })
      .eq("id", dish.ids["Almond cream"])
      .throwOnError();
  const planning = /\/rest\/v1\/(planned_uses|stock_amounts)/;
  const places = () =>
    page
      .locator(
        ".beside > :first-child > .row, [aria-label=Ingredients] .row, [aria-label=Steps] .row",
      )
      .evaluateAll((all) =>
        all.map((one) => {
          const { top, height } = one.getBoundingClientRect();
          return [Math.round(top + scrollY), Math.round(height)];
        }),
      );
  const list = rows(page, "Ingredients");
  await forgetHowMuch("Sugar snaps");
  // The longest remark, beside a name of one line and beside one of two.
  await db
    .from("products")
    .update({ is_staple: true })
    .eq("id", dish.ids["Purple rice"])
    .throwOnError();
  await rename(long);
  try {
    for (const width of [390, 360]) {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(planning, async (route) => {
        await held;
        await route.continue();
      });
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`/recipes/${dish.recipe}`);
      await expect(list).toHaveText([
        "150 gPurple rice",
        `600 ml${long}`,
        "Sugar snaps How much?", // the small line below the name is empty
        "1 glassAyranfor Teen",
      ]);
      const before = await places();
      expect(before).toHaveLength(1 + 4 + 3); // the summary, still empty, the foods and the steps
      release();
      await expect(list).toHaveText([
        "150 gPurple ricemaybe at home",
        `600 ml${long}maybe at home`,
        "Sugar snapsto buyHow much?",
        "1 glassAyranfor Teento buy",
      ]);
      await remarkLooks(list.nth(2), "to buy", INK);
      expect(await places()).toEqual(before);
      await checkLook(page);
      await page.unroute(planning);
    }
  } finally {
    await rename("Almond cream");
  }
});

test("without a signal the ingredients stand there without remarks, and with it they come", async ({
  page,
  context,
}) => {
  const list = rows(page, "Ingredients");
  const known = [
    "150 gPurple riceto buy",
    "600 mlAlmond creamto buy",
    "300 gSugar snapsto buy",
    "1 glassAyranfor Teento buy",
  ];
  const plain = known.map((row) => row.replace("to buy", ""));
  const forEverybody = [
    "300 gPurple rice",
    "400 mlAlmond cream",
    "200 gSugar snaps",
  ];
  for (const { missing, shown, line } of [
    {
      missing: /\/rest\/v1\/(planned_uses|stock_amounts)/,
      shown: plain,
      line: "25 minutes, for 2 tonight",
    },
    // Not even whether it is planned.
    {
      missing: /\/rest\/v1\/(planned_meals|planned_uses|stock_amounts)/,
      shown: forEverybody,
      line: "25 minutes, for 3",
    },
  ]) {
    let lose = () => {};
    const lost = new Promise<void>((resolve) => {
      lose = resolve;
    });
    await page.route(missing, async (route) => {
      await lost;
      await route.abort("internetdisconnected");
    });
    const asked = page.waitForRequest(missing);
    await page.goto(`/recipes/${dish.recipe}`);
    await asked;
    await context.setOffline(true);
    lose();
    await expect(list).toHaveText(shown, { timeout: 12_000 }); // a lost request is repeated for about 7 seconds
    await expect(page.getByText(line, { exact: true })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(list).toHaveText(shown);
    await checkLook(page);
    await page.unroute(missing);
    await context.setOffline(false);
    await expect(list).toHaveText(known);
    await expect(page.getByText("25 minutes, for 2 tonight")).toBeVisible();
  }
});

test("a dinner that is eaten needs nothing any more", async ({ page }) => {
  await db
    .from("planned_meals")
    .update({ status: "cooked" })
    .eq("id", dish.meal)
    .throwOnError();
  const planning = page.waitForResponse(/\/rest\/v1\/planned_uses/);
  await page.goto(`/recipes/${dish.recipe}?meal=${dish.meal}`);
  await planning;
  await expect(page.getByText("25 minutes, for 2 tonight")).toBeVisible();
  await expect(rows(page, "Ingredients")).toHaveText([
    "150 gPurple rice",
    "600 mlAlmond cream",
    "300 gSugar snaps",
    "1 glassAyranfor Teen",
  ]);
  // No empty line where the summary would stand.
  await expect(page.locator(".beside > :first-child > .row")).toHaveCount(0);
  await checkLook(page);
});

test("leftovers: the page says where they come from, and of their food nothing is to buy or at home", async ({
  page,
}) => {
  const today = todayIn("America/Los_Angeles");
  const day = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
      weekday: "long",
      timeZone: "UTC",
    });
  // Days on which the sample household has no dinner.
  const later = addDays(today, 20);
  const before = addDays(today, -20);
  const rest = await dish.planAgain(later, dish.meal);
  const shows = async (from: string, glass: string) => {
    await expect(
      page.getByText(`25 minutes, for 3 on ${day(later)}`),
    ).toBeVisible();
    await expect(page.locator(".beside > :first-child > .row")).toHaveText(
      `Leftovers from ${from}`,
    );
    // Only the glass beside them is not cooked yet.
    await expect(rows(page, "Ingredients")).toHaveText([
      "300 gPurple rice",
      "400 mlAlmond cream",
      "200 gSugar snaps",
      `1 glassAyranfor Teen${glass}`,
    ]);
    await expect(page.getByRole("link", { name: "Shopping list" })).toHaveCount(
      0,
    );
    await checkLook(page);
  };
  await page.goto(`/recipes/${dish.recipe}?meal=${rest}`);
  await shows("tonight", "to buy");

  // The pot was cooked on an earlier day, and everything is there again.
  await putHome({
    "Purple rice": 2000,
    "Almond cream": 2000,
    "Sugar snaps": 2000,
    Ayran: 2000,
  });
  await db
    .from("planned_meals")
    .update({ date: before, status: "cooked" })
    .eq("id", dish.meal)
    .throwOnError();
  await page.reload();
  await shows(day(before), "at home");
});

test("a recipe can rest or leave the list, and both can be undone", async ({
  page,
}) => {
  // The recipe itself ends with the closed Nutrition section.
  await page.goto(`/recipes/${dish.recipe}`);
  await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
  await expect(page.locator("main summary")).toHaveText("Nutrition");
  await expect(
    page.getByRole("button", { name: /Not for a while|Remove from Recipes/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Edit" }).click();
  const rests = async () =>
    (
      await db
        .from("reactions")
        .select("id")
        .eq("recipe_id", dish.recipe)
        .throwOnError()
    ).data.length;
  await page.getByRole("button", { name: "Not for a while" }).click();
  await expect(page.getByText("Not suggested for 30 days")).toBeVisible();
  expect(await rests()).toBe(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(rests).toBe(0);
  await checkLook(page);
  await page.getByRole("button", { name: "Remove from Recipes" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  await expect(page.getByText("Creamy snaps removed")).toBeVisible();
  await expect(page.locator("main a.row").first()).toBeVisible();
  await expect(page.locator("main a.row", { hasText: "Creamy" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("main a.row", { hasText: "Creamy" })).toBeVisible();
});

// ---- cooking ------------------------------------------------------------------------------------------------------------

test("timers run on while you change steps, leave the page and reload", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  await expect(page.getByText("Rinse 150 g purple rice.")).toBeVisible();
  await checkLook(page);
  await page.getByRole("button", { name: "Start timer, 12:00" }).click();
  await page.clock.runFor("01:00");
  await expect(
    page.getByRole("button", { name: /Pause timer, 1[01]:/ }),
  ).toBeVisible();

  await next(page).click();
  const rice = page.getByRole("button", { name: /^Cook the rice/ });
  await expect(rice).toContainText(/1[01]:\d\d/);
  await page.getByRole("button", { name: "Start timer, 8:00" }).click();
  await page.clock.runFor("02:00");
  await checkLook(page);

  await page.reload();
  await expect(step(page, "Heat the cream")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Pause timer, 5:/ }),
  ).toBeVisible();
  await expect(rice).toContainText(/8:\d\d/);

  // Paused, it stands still while the other one goes on.
  await page.getByRole("button", { name: /Pause timer/ }).click();
  const paused = page.getByRole("button", { name: /Start timer, 5:/ });
  const before = await paused.getAttribute("aria-label");
  await page.clock.runFor("01:00");
  await expect(rice).toContainText(/7:\d\d/);
  expect(await paused.getAttribute("aria-label")).toBe(before);
  await paused.click();

  await page.getByRole("link", { name: "Close" }).click();
  await expect(
    page.getByRole("link", { name: "Continue cooking" }),
  ).toBeVisible();
  await page.clock.runFor("06:00");
  await expect(page.getByText("Heat the cream: done")).toBeVisible();
  await page.getByRole("link", { name: "Continue cooking" }).click();
  await expect(page.getByRole("button", { name: "Timer done" })).toBeVisible();
  await page.clock.runFor("03:00");
  await expect(rice).toContainText("Done");
  await expect(page.getByRole("status")).toHaveText("Cook the rice: done");
  await rice.click();
  await expect(step(page, "Cook the rice")).toBeVisible();
});

const said = (page: Page) => page.getByText("Cook the rice: done");
/** Looks once. toBeHidden() would wait until the message has gone by itself, and never fail. */
const isQuiet = async (page: Page) => {
  await page.clock.runFor("00:02");
  expect(await said(page).count()).toBe(0);
};

test("a timer rings once on any page, and an old one stays quiet", async ({
  page,
}) => {
  await page.clock.install();
  const start = async () => {
    await page.goto(`/cook/${dish.meal}`);
    await page.getByRole("button", { name: "Start timer, 12:00" }).click();
    await expect(
      page.getByText("Rings only while the app is on the screen"),
    ).toBeVisible();
    await page.goto("/shopping");
    await expect(page.getByRole("navigation")).toBeVisible();
  };
  await start();
  await expect(said(page)).toBeHidden();
  await page.clock.runFor("12:05");
  await expect(said(page)).toBeVisible();
  await page.clock.runFor("00:10");
  await expect(said(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("navigation")).toBeVisible();
  await isQuiet(page);

  // The phone was locked and is opened again 40 minutes after the end.
  await page.goto(`/cook/${dish.meal}`);
  await page.getByRole("button", { name: "Timer done" }).click();
  await start();
  await page.clock.fastForward("52:00");
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("cooking")?.includes("null")),
    )
    .toBe(true);
  await isQuiet(page);
  await page.goto(`/cook/${dish.meal}`);
  await expect(page.getByRole("button", { name: "Timer done" })).toBeVisible();
});

test("two tabs on one phone ring once", async ({ page, context }) => {
  await context.clock.install();
  await page.goto(`/cook/${dish.meal}`);
  await page.getByRole("button", { name: "Start timer, 12:00" }).click();
  await page.goto("/shopping");
  const tab = await context.newPage();
  await tab.goto("/recipes");
  await expect(tab.locator("main a.row").first()).toBeVisible();
  await context.clock.runFor("12:03");
  const rang = async () =>
    (await said(page).count()) + (await said(tab).count());
  await expect.poll(rang).toBeGreaterThan(0);
  await context.clock.runFor("00:02");
  expect(await rang()).toBe(1);
});

test("a step with an amount nobody understands stays as written, with the amounts one tap away", async ({
  page,
}) => {
  const text = "Dice 2 peppers and stir them into 400 ml almond cream.";
  await db
    .from("recipes")
    .update({ steps: [{ title: "Add the peppers", text, minutes: null }] })
    .eq("id", dish.recipe)
    .throwOnError();
  await forgetHowMuch("Sugar snaps");
  await page.goto(`/recipes/${dish.recipe}`);
  const steps = page.getByRole("region", { name: "Steps" });
  await expect(steps).toContainText(text);
  await expect(steps).toContainText("Written for 3");
  await checkLook(page);
  await page.goto(`/cook/${dish.meal}`);
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByText("Written for 3")).toBeVisible();
  await page.getByRole("button", { name: "Amounts for this meal" }).click();
  await expect(page.getByRole("dialog").locator(".row")).toHaveText([
    "150 gPurple rice",
    "600 mlAlmond cream",
    "Sugar snapsHow much?",
  ]);
  await checkLook(page);
});

test("without a signal cooking goes on to the plates and back", async ({
  page,
  context,
}) => {
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Start timer, 12:00" }).click();
  await next(page).click();
  await expect(step(page, "Heat the cream")).toBeVisible();
  await next(page).click();
  await expect(page.getByText("Stir in the sugar snaps.")).toBeVisible();
  await expect(page.getByText("300 g sugar snaps")).toBeVisible();
  await page.getByRole("button", { name: "Serve" }).click();
  await expect(step(page, "On the plates")).toBeVisible();
  await expect(page.getByRole("cell", { name: "1 glass" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(step(page, "Add the peas")).toBeVisible();
  await context.setOffline(false);
});

const noSignal = (page: Page) => page.getByRole("link", { name: "No signal" });
/** Next asks again for a page that it could not get, right after the signal is back. */
const staysHere = async (page: Page) => {
  await page.waitForTimeout(2500);
  expect(new URL(page.url()).pathname).toBe(`/cook/${dish.meal}`);
};

test("Close and Done without a signal: the page stays, says so, and does not leave later", async ({
  page,
  context,
}) => {
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("link", { name: "Close" }).click();
  await expect(noSignal(page)).toBeVisible();
  await checkLook(page);
  await next(page).click();
  await expect(step(page, "Heat the cream")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("link", { name: "Close" })).toBeVisible();
  await staysHere(page);

  await next(page).click();
  await page.getByRole("button", { name: "Serve" }).click();
  await context.setOffline(true);
  await page.getByRole("link", { name: "Done" }).click();
  await expect(noSignal(page)).toBeVisible();
  await checkLook(page);
  // Not done yet: the step is still known.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(step(page, "Add the peas")).toBeVisible();
  await page.getByRole("button", { name: "Serve" }).click();
  await context.setOffline(false);
  await staysHere(page);
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveURL("/");
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
});

test("a signal that is gone without the phone knowing: Done does not leave later either", async ({
  page,
}) => {
  await page.goto(`/cook/${dish.meal}`);
  await next(page).click();
  await next(page).click();
  await page.getByRole("button", { name: "Serve" }).click();
  await expect(step(page, "On the plates")).toBeVisible();
  await page.route("**/*", (route) => route.abort());
  await page.getByRole("link", { name: "Done" }).click();
  await expect(noSignal(page)).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(step(page, "Add the peas")).toBeVisible();
  await page.unroute("**/*");
  await staysHere(page);
  await expect(step(page, "Add the peas")).toBeVisible();
});

test("the other phone cancels the meal while this one cooks it", async ({
  page,
}) => {
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  const { data: seen } = await db
    .from("planned_meals")
    .select("recipe_id, title, date, slot, status")
    .eq("id", dish.meal)
    .single()
    .throwOnError();
  await expect
    .poll(
      async () => {
        await db.rpc("cancel_meal", {
          p_meal_id: dish.meal,
          p_expected: seen,
        });
        return page.getByText("This meal was canceled.").isVisible();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await checkLook(page);
});

test("the other phone changes the dish while this one cooks", async ({
  page,
}) => {
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  const other = await anotherDish(db);
  // The page listens a moment after it is shown, so the change is made until it was heard.
  await expect
    .poll(
      async () => {
        await db
          .from("planned_meals")
          .update({ recipe_id: other.id, title: other.title })
          .eq("id", dish.meal)
          .throwOnError();
        return page.getByText("This meal was just changed.").isVisible();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await expect(page.locator(".bar b")).toHaveText(
    other.short_title ?? other.title,
  );
});

// ---- plates -------------------------------------------------------------------------------------------------------------

const table = (page: Page) => page.locator("table tr");

test("who eats what: rounded grams, a glass, nobody who is out", async ({
  page,
}) => {
  await page.goto(`/plates/${dish.meal}`);
  await expect(table(page)).toHaveText([
    "Adult 1Teen",
    "Rice150 g300 g",
    "Peas410 g490 g",
    "Ayran1 glass",
  ]);
  await checkLook(page);
  await page.getByRole("button", { name: "Something was different" }).click();
  await expect(page.getByRole("dialog")).toContainText("Teen");
  await checkLook(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("something was different: less for one, and one more person who ate here after all", async ({
  page,
}) => {
  await page.goto(`/plates/${dish.meal}`);
  const sheet = page.getByRole("dialog");
  const people = table(page).first();
  await expect(people).toHaveText("Adult 1Teen");
  await page.getByRole("button", { name: "Something was different" }).click();
  await sheet.getByRole("button", { name: /^Teen/ }).click();
  await checkLook(page);
  await sheet.getByRole("radio", { name: "Less" }).click();
  await expect(sheet.getByRole("button", { name: /^Teen/ })).toContainText(
    "less",
  );
  await expect(page.locator(".toast")).toContainText(/Teen.*less/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(sheet.getByRole("button", { name: /^Teen/ })).toContainText(
    "as planned",
  );

  await sheet.getByRole("button", { name: /^Adult 2/ }).click();
  await sheet.getByRole("radio", { name: "Ate here" }).click();
  await expect(page.locator(".toast")).toContainText(/Adult 2.*ate here/);
  await page.keyboard.press("Escape");
  await expect(people).toHaveText("Adult 1Adult 2Teen");
  await checkLook(page);
  // Nobody is left with an empty plate.
  const rice = table(page).filter({ hasText: "Rice" });
  await expect(rice).toHaveText(/^Rice\d+ g\d+ g\d+ g$/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(people).toHaveText("Adult 1Teen");
  await expect(rice).toHaveText("Rice150 g300 g");
});

test("a weighed pot changes every plate, on both phones, and can be undone", async ({
  page,
  secondPhone,
}) => {
  await page.goto(`/plates/${dish.meal}`);
  await secondPhone.goto(`/plates/${dish.meal}`);
  const rice = (on: Page) => table(on).nth(1);
  await expect(rice(secondPhone)).toHaveText("Rice150 g300 g");
  await page.getByText("Weighed it?").click();
  const field = page.getByLabel("Rice, cooked, in grams");
  await expect(field).toHaveValue("450 g");
  await checkLook(page);
  await field.click();
  await field.pressSequentially("600");
  await field.press("Enter");
  await expect(rice(page)).toHaveText("Rice200 g400 g");
  await expect(page.getByText("Rice: 600 g")).toBeVisible();
  const remembered = async () =>
    (
      await db
        .from("recipe_components")
        .select("cooked_weight_g")
        .eq("id", dish.rice)
        .single()
        .throwOnError()
    ).data.cooked_weight_g;
  expect(await remembered()).toBe(1200); // half of the recipe weighed 600 g
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rice(page)).toHaveText("Rice150 g300 g");
  await expect.poll(remembered).toBeNull();
  await expect(rice(secondPhone)).toHaveText("Rice150 g300 g");
  await field.click();
  await field.pressSequentially("900");
  await field.press("Enter");
  await expect(rice(secondPhone)).toHaveText("Rice300 g600 g", {
    timeout: 20_000,
  });
});

/** The pot of rice, everybody's plate and what the recipe remembers, as the database keeps them. */
const potOfRice = async () => {
  const { data } = await db
    .from("planned_components")
    .select(
      "cooked_g, cooked_g_measured, portions (grams), recipe_components!inner (cooked_weight_g)",
    )
    .eq("planned_meal_id", dish.meal)
    .eq("recipe_component_id", dish.rice)
    .single()
    .throwOnError();
  return {
    cooked: data.cooked_g,
    isWeighed: data.cooked_g_measured,
    // To 0.1 g.
    plates: data.portions
      .map(({ grams }) => Math.round(grams * 10) / 10)
      .sort((a, b) => a - b),
    remembered: data.recipe_components.cooked_weight_g,
  };
};
const weighRice = async (on: Page, grams: number) => {
  const field = on.getByLabel("Rice, cooked, in grams");
  await field.click();
  await field.pressSequentially(String(grams));
  await field.press("Enter");
  await expect(on.locator(".toast")).toContainText(`Rice: ${grams} g`);
};

/** Pounds and ounces for this household, until the test is over. */
const inOunces = async (run: () => Promise<void>) => {
  const setUnits = (recipe_units: "metric" | "us") =>
    db
      .from("households")
      .update({ recipe_units })
      .not("id", "is", null)
      .throwOnError();
  await setUnits("us");
  try {
    await run();
  } finally {
    await setUnits("metric");
  }
};

test("in pounds and ounces: the recipe, the step, the plates and the scale", async ({
  page,
}) =>
  inOunces(async () => {
    const amounts = page
      .getByRole("region", { name: "Ingredients" })
      .locator(".row .left");
    await page.goto(`/recipes/${dish.recipe}`);
    await expect(amounts).toHaveText([
      "5.5 oz",
      "2½ cups",
      "10.5 oz",
      "1 glass",
    ]);
    await expect(page.getByText("Rinse 5.5 oz purple rice.")).toBeVisible();
    await expect(page.getByText("Pour 2½ cups almond cream")).toBeVisible();
    await checkLook(page);
    await page.goto(`/cook/${dish.meal}`);
    await expect(
      page.getByText("Rinse 5.5 oz purple rice.").first(),
    ).toBeVisible();

    await page.goto(`/plates/${dish.meal}`);
    await expect(table(page)).toHaveText([
      "Adult 1Teen",
      "Rice5.5 oz10.5 oz",
      "Peas14.5 oz17 oz",
      "Ayran1 glass",
    ]);
    await page.getByText("Weighed it?").click();
    const field = page.getByLabel("Rice, cooked, in ounces");
    await expect(field).toHaveValue("16 oz");
    const before = await potOfRice();
    // 16 oz is not 450 g to the gram. Whoever only looks changes nothing.
    await field.click();
    await field.press("Enter");
    await field.fill("16");
    await field.press("Enter");
    await expect(field).toHaveValue("16 oz");
    expect(await potOfRice()).toEqual(before);
    for (const [typed, shown, cooked] of [
      ["20", "20 oz", 567],
      ["1 lb 8 oz", "24 oz", 680],
      ["600 g", "21 oz", 600],
    ] as const) {
      await field.click();
      await field.fill(typed);
      await field.press("Enter");
      await expect(page.locator(".toast")).toContainText(`Rice: ${shown}`);
      await expect(field).toHaveValue(shown);
      await expect.poll(async () => (await potOfRice()).cooked).toBe(cooked);
    }
    await checkLook(page);
  }));

test("in pounds and ounces a recipe is still edited as it was written", async ({
  page,
}) =>
  inOunces(async () => {
    const saved = async () =>
      (
        await db
          .from("recipes")
          .select(
            "title, steps, recipe_components (position, recipe_ingredients (position, quantity, unit, grams, grams_source))",
          )
          .eq("id", dish.recipe)
          .order("position", { referencedTable: "recipe_components" })
          .single()
          .throwOnError()
      ).data;
    const before = await saved();
    await page.goto(`/recipes/${dish.recipe}/edit`);
    await expect(page.getByText("Amounts as written")).toBeVisible();
    const rice = page.getByRole("button", { name: /Purple rice/ }).first();
    await expect(rice).toContainText("300 g");
    await checkLook(page);
    await rice.click();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByLabel("Title").fill(`${TITLE} again`);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
    expect(await saved()).toEqual({ ...before, title: `${TITLE} again` });

    // A number that is asked for is one in ounces, and is saved as that.
    await forgetHowMuch("Sugar snaps");
    await page.reload();
    await page.getByRole("link", { name: /Sugar snaps.*How much/ }).click();
    await expect(page.getByLabel("Unit")).toHaveValue("oz");
    await expect(page.getByRole("dialog").getByLabel("How much")).toBeFocused();
    await page.keyboard.type("8", { delay: 60 });
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
    const { data: snaps } = await db
      .from("recipe_ingredients")
      .select("quantity, unit, grams, products!inner(name)")
      .eq("products.name", "Sugar snaps")
      .single()
      .throwOnError();
    expect(snaps).toMatchObject({ quantity: 8, unit: "oz", grams: 226.8 });
  }));

test("Undo does not take back what the other phone weighed since", async ({
  page,
  secondPhone,
}) => {
  // This phone hears nothing of the other one, so its Undo is as old as it can be.
  await page.routeWebSocket(/realtime/, () => {});
  for (const phone of [page, secondPhone]) {
    await phone.goto(`/plates/${dish.meal}`);
    await phone.getByText("Weighed it?").click();
  }
  await weighRice(page, 600);
  await secondPhone.reload();
  await secondPhone.getByText("Weighed it?").click();
  const rice = (on: Page) => table(on).nth(1);
  await expect(rice(secondPhone)).toHaveText("Rice200 g400 g");
  await weighRice(secondPhone, 900);
  const newer = {
    cooked: 900,
    isWeighed: true,
    plates: [300, 600],
    remembered: 1800,
  };
  expect(await potOfRice()).toEqual(newer);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".toast")).toHaveText(
    "This meal was just changed.",
  );
  await checkLook(page);
  expect(await potOfRice()).toEqual(newer);
  for (const phone of [page, secondPhone])
    await expect(rice(phone)).toHaveText("Rice300 g600 g");

  // The same for a weight typed on a screen that is out of date.
  await db
    .rpc("weigh_component", {
      p_planned_component_id: (
        await db
          .from("planned_components")
          .select("id")
          .eq("planned_meal_id", dish.meal)
          .eq("recipe_component_id", dish.rice)
          .single()
          .throwOnError()
      ).data.id,
      p_cooked_g: 750,
    })
    .throwOnError();
  const field = page.getByLabel("Rice, cooked, in grams");
  await field.click();
  await field.pressSequentially("800");
  await field.press("Enter");
  await expect(page.locator(".toast")).toHaveText(
    "This meal was just changed.",
  );
  await expect(rice(page)).toHaveText("Rice250 g500 g");
  expect((await potOfRice()).cooked).toBe(750);
});

test("a heavy pot: thousands are written and read with a comma", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/plates/${dish.meal}`);
  await page.getByText("Weighed it?").click();
  const field = page.getByLabel("Rice, cooked, in grams");
  const rice = table(page).nth(1);
  await field.click();
  await field.pressSequentially("4,500");
  await field.press("Enter");
  await expect(page.locator(".toast")).toContainText("Rice: 4,500 g");
  await expect(rice).toHaveText("Rice1,500 g3,000 g");
  await expect(field).toHaveValue("4,500 g");
  expect((await potOfRice()).cooked).toBe(4500);
  await checkLook(page);
  // Everything on this page starts at the left edge: the words, not only their boxes.
  const left = (what: ReturnType<Page["locator"]>) =>
    what.evaluate((element) => {
      const words = document.createRange();
      words.selectNodeContents(element);
      return Math.round(words.getBoundingClientRect().x);
    });
  const edge = await left(page.locator("h1"));
  expect([
    await left(rice.locator("th")),
    await left(page.getByText("Weighed it?")),
    await left(page.locator("main label .what").first()),
  ]).toEqual([edge, edge, edge]);
});

test("a slip of the finger on a weight leaves the plates as they were", async ({
  page,
}) => {
  await page.goto(`/plates/${dish.meal}`);
  await page.getByText("Weighed it?").click();
  const rice = table(page).nth(1);
  await expect(rice).toHaveText("Rice150 g300 g");
  await weighRice(page, 20);
  await expect(rice).toHaveText("Rice5 g15 g");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(potOfRice).toEqual({
    cooked: 450,
    isWeighed: false,
    plates: [150, 300],
    remembered: null,
  });
  await weighRice(page, 20);
  await weighRice(page, 450);
  expect(await potOfRice()).toEqual({
    cooked: 450,
    isWeighed: true,
    plates: [150, 300],
    remembered: 900,
  });
  await page.reload();
  await expect(rice).toHaveText("Rice150 g300 g");
});

test("a pot that does not divide evenly: every screen reads the meal, and none shows a decimal", async ({
  page,
}) => {
  await page.goto(`/plates/${dish.meal}`);
  await page.getByText("Weighed it?").click();
  await weighRice(page, 377);
  await page.getByRole("button", { name: "Something was different" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: /^Teen/ }).click();
  await sheet.getByRole("radio", { name: "Less" }).click();
  await expect(page.locator(".toast")).toContainText("Teen");
  const { data } = await db
    .from("intake_items")
    .select("grams, intake_meals!inner (planned_meal_id)")
    .eq("intake_meals.planned_meal_id", dish.meal)
    .throwOnError();
  // 300 of 450 g, now of 377 g, and of that 0.7.
  expect(data.map(({ grams }) => grams)).toContain(175.9);
  for (const [path, shown] of [
    [`/plates/${dish.meal}`, "125 g"],
    [`/cook/${dish.meal}`, "Cook the rice"],
    [`/recipes/${dish.recipe}`, "Purple rice"],
    ["/", "Creamy snaps"],
    ["/earlier", "Earlier"],
    ["/nutrition", "of protein a day"],
  ] as const) {
    await page.goto(path);
    const main = page.locator("main");
    await expect(main.getByText(shown).first()).toBeVisible();
    for (const closed of await main.locator("summary").all())
      await closed.click();
    await expect(main.getByText(/\d\.\d+ ?g\b/)).toHaveCount(0);
  }
  await page.goto(`/plates/${dish.meal}`);
  await page.getByText("Weighed it?").click();
  await expect(page.getByLabel("Rice, cooked, in grams")).toHaveValue("377 g");
});

test("a weight that cannot be saved goes back and says so", async ({
  page,
}) => {
  await page.route("**/rpc/weigh_component", (route) =>
    route.fulfill({ status: 403, json: { code: "42501", message: "no" } }),
  );
  await page.goto(`/plates/${dish.meal}`);
  await page.getByText("Weighed it?").click();
  const field = page.getByLabel("Rice, cooked, in grams");
  await field.fill("600");
  await field.press("Enter");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator(".toast")).not.toContainText("600 g");
  await expect(table(page).nth(1)).toHaveText("Rice150 g300 g");
});

// ---- the editor ---------------------------------------------------------------------------------------------------------

const add = async (page: Page, label: string, text: string) => {
  await page.getByLabel(label).fill(text);
  await page.getByLabel(label).press("Enter");
};
const done = (page: Page) => page.getByRole("button", { name: "Done" }).click();
const rows = (page: Page, name: string) =>
  page.getByRole("region", { name }).locator(".row");

recipesTest(
  "type a recipe in, change a line, drop and keep changes",
  async ({ page }) => {
    const { client } = await signIn("recipes");
    const title = "Typed lentil soup";
    await client.from("recipes").delete().eq("title", title).throwOnError();
    await client
      .from("products")
      .delete()
      .in("name", ["Beluga lentils", "Salsify", "Spelt crackers"])
      .throwOnError();
    const id = randomUUID();
    await page.goto(`/recipes/${id}/edit?title=Typed%20lentil%20soup`);
    await expect(page.getByLabel("Title")).toHaveValue(title);
    await expect(saveButton(page)).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "For 3, dinner", exact: true }),
    ).toBeVisible();
    // Nothing to put to rest or to remove yet.
    await expect(page.getByText("Remove from Recipes")).toHaveCount(0);
    await add(page, "Add an ingredient", "250 g beluga lentils");
    await add(page, "Add an ingredient", "2 salsify, sliced");
    await add(page, "Add an ingredient", "salt");
    // A saved food that fits is one tap, with the amount typed so far.
    const { data: known } = await client
      .from("products")
      .select("name")
      .is("archived_at", null)
      .order("name")
      .limit(1)
      .single()
      .throwOnError();
    const savedFood = known.name;
    await page.getByLabel("Add an ingredient").fill(`150 g ${savedFood}`);
    await checkLook(page);
    await page.getByRole("button", { name: `${savedFood} Add` }).click();
    await add(page, "Add a step", "Simmer everything for 25 minutes.");
    await expect(rows(page, "Ingredients")).toHaveText([
      "250 gBeluga lentils",
      "2Salsify, sliced",
      "Salt",
      `150 g${savedFood}`,
    ]);

    await rows(page, "Ingredients").nth(1).click();
    await checkLook(page);
    const type = async (label: string, text: string) => {
      await page.getByLabel(label).click();
      await page.getByLabel(label).pressSequentially(text, { delay: 60 });
    };
    await type("How much", "3");
    await type("Weight of one piece in grams", "200");
    await done(page);
    await rows(page, "Ingredients").first().click();
    await page.getByLabel("Unit").selectOption("kg");
    await type("How much", "0.25");
    await done(page);
    await expect(rows(page, "Ingredients").first()).toHaveText(
      "0.25 kgBeluga lentils",
    );
    await rows(page, "Steps").first().click();
    await expect(page.getByLabel("Minutes of the timer")).toHaveValue("25");
    await checkLook(page);
    await page.getByLabel("Title of this step").fill("Simmer");
    await done(page);
    await page.getByRole("button", { name: /^For 3/ }).click();
    await checkLook(page);
    await type("Minutes", "40");
    await page.getByRole("checkbox", { name: "Lunch" }).click();
    await done(page);
    await page.getByRole("button", { name: "Add a side" }).click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "Side" }),
    ).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill("Toast");
    await checkLook(page);
    await done(page);
    await page
      .getByLabel("Add an ingredient")
      .nth(1)
      .fill("3 slices spelt crackers");
    await page.getByLabel("Add an ingredient").nth(1).press("Enter");
    await expect(rows(page, "Ingredients")).toHaveText([
      "0.25 kgBeluga lentils",
      "3Salsify, sliced",
      "Salt",
      `150 g${savedFood}`,
      "ToastChange",
      "3 slicesSpelt crackers",
    ]);
    await checkLook(page);
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page).toHaveURL(new RegExp(`/recipes/${id}$`));
    await expect(
      page.getByText("40 minutes, for 3", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Salsify", { exact: true })).toBeVisible();
    const { data: saved } = await client
      .from("recipes")
      .select(
        "slots, steps, recipe_components (name, role, recipe_ingredients (grams, grams_source, products (name, nutrition_source)))",
      )
      .eq("id", id)
      .single()
      .throwOnError();
    expect(saved.slots).toEqual(["lunch", "dinner"]);
    expect(saved.steps).toEqual([
      {
        title: "Simmer",
        text: "Simmer everything for 25 minutes.",
        minutes: 25,
      },
    ]);
    const partNamed = (name: string) =>
      saved.recipe_components.find((part) => part.name === name);
    expect(partNamed(title)?.role).toBe("mixed");
    expect(partNamed("Toast")?.role).toBe("carb");
    expect(partNamed(title)?.recipe_ingredients).toContainEqual({
      grams: 600,
      grams_source: "estimate",
      products: { name: "Salsify", nutrition_source: "missing" },
    });

    // Cancel drops a change, Undo brings it back.
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Title").fill("Another title");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(step(page, title)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Title")).toHaveValue("Another title");

    // A save that fails keeps what was typed.
    await page.route("**/rpc/save_recipe", (route) =>
      route.fulfill({ status: 403, json: { code: "42501", message: "no" } }),
    );
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Another title");
  },
);

recipesTest(
  "Save takes in what is still typed, once, and asks about what it does not understand",
  async ({ page }) => {
    const { client } = await signIn("recipes");
    const title = "Half typed soup";
    const NEW = ["Adzuki beans", "Teff crackers"];
    await client.from("recipes").delete().eq("title", title).throwOnError();
    await client.from("products").delete().in("name", NEW).throwOnError();
    const id = randomUUID();
    await page.goto(`/recipes/${id}/edit?title=Half%20typed%20soup`);
    const ingredient = page.getByLabel("Add an ingredient");
    const step = page.getByLabel("Add a step");
    await expect(saveButton(page)).toBeDisabled();
    // The only ingredient, and nobody pressed return.
    await ingredient.pressSequentially("250 g adzuki beans");
    await expect(ingredient).toHaveValue("250 g adzuki beans");
    await expect(saveButton(page)).toBeEnabled();
    await step.pressSequentially("Boil everything for 20 minutes.");

    // Cancel drops it, Undo puts it back into the fields.
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(ingredient).toHaveValue("250 g adzuki beans");
    await expect(step).toHaveValue("Boil everything for 20 minutes.");

    // A side has no name yet, and neither has the pot above it.
    await page.getByRole("button", { name: "Add a side" }).click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "Side" }),
    ).toBeVisible();
    await checkLook(page);
    await done(page);
    await expect(rows(page, "Ingredients")).toHaveText(["SideChange"]);

    // An amount of what? Neither return nor Save loses it.
    const side = ingredient.nth(1);
    await side.fill("200 g");
    await side.press("Enter");
    await expect(page.locator(".toast")).toHaveText("Which food?");
    await expect(side).toHaveValue("200 g");
    await saveButton(page).click();
    await expect(page.locator(".toast")).toHaveText("Which food?");
    await expect(side).toHaveValue("200 g");
    await expect(page).toHaveURL(/\/edit/);
    await checkLook(page);
    await side.fill("200 g teff crackers");

    // A save that fails has taken it in all the same: the fields are empty, and the second try adds nothing twice.
    await page.route("**/rpc/save_recipe", (route) =>
      route.fulfill({ status: 403, json: { code: "42501", message: "no" } }),
    );
    await saveButton(page).click();
    await expect(rows(page, "Ingredients")).toHaveText([
      "250 gAdzuki beans",
      "SideChange",
      "200 gTeff crackers",
    ]);
    await expect(rows(page, "Steps")).toHaveText([
      "1Boil everything for 20 minutes.",
    ]);
    for (const field of [ingredient.first(), side, step])
      await expect(field).toHaveValue("");
    await page.unroute("**/rpc/save_recipe");
    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/recipes/${id}$`));
    const { data: saved } = await client
      .from("recipes")
      .select(
        "steps, recipe_components (name, recipe_ingredients (quantity, products (name)))",
      )
      .eq("id", id)
      .order("position", { referencedTable: "recipe_components" })
      .single()
      .throwOnError();
    expect(saved).toEqual({
      steps: [
        { title: null, text: "Boil everything for 20 minutes.", minutes: 20 },
      ],
      recipe_components: [
        {
          name: title,
          recipe_ingredients: [
            { quantity: 250, products: { name: "Adzuki beans" } },
          ],
        },
        {
          name: "Side",
          recipe_ingredients: [
            { quantity: 200, products: { name: "Teff crackers" } },
          ],
        },
      ],
    });

    // Opened again it looks the same: the title does not stand there twice.
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(rows(page, "Ingredients")).toHaveText([
      "250 gAdzuki beans",
      "SideChange",
      "200 gTeff crackers",
    ]);
  },
);

for (const [how, close] of [
  ["Done", done],
  [
    "a tap beside the sheet",
    (page: Page) => page.locator(".scrim").click({ position: { x: 20, y: 5 } }),
  ],
  ["Escape", (page: Page) => page.keyboard.press("Escape")],
] as const)
  recipesTest(`another food is taken with ${how}`, async ({ page }) => {
    const id = randomUUID();
    await page.goto(`/recipes/${id}/edit?title=Never%20saved`);
    await add(page, "Add an ingredient", "250 g beluga lentils");
    const list = rows(page, "Ingredients");
    await list.first().click();
    const sheet = page.getByRole("dialog");
    // The amount too: one does not overwrite the other.
    await sheet.getByLabel("How much").fill("300");
    await sheet.getByLabel("Another food").pressSequentially("salsify");
    await close(page);
    await expect(sheet).toBeHidden();
    await expect(list).toHaveText(["300 gSalsify"]);
    // Only once: the field is empty the next time.
    await list.first().click();
    await expect(sheet.getByLabel("Another food")).toHaveValue("");
    await checkLook(page);
  });

recipesTest(
  "an import asks: saved foods first, and only a number answers how many",
  async ({ page }) => {
    const { client } = await signIn("recipes");
    const TITLE = "Read from a photo";
    const NEW = ["Black salsify", "Spelt flakes"];
    const { data: saved } = await client
      .from("products")
      .select("id, name")
      .is("archived_at", null)
      .not("name", "in", `(${NEW.map((name) => `"${name}"`).join()})`)
      .order("name")
      .limit(2)
      .throwOnError();
    const [first, second] = saved;
    if (!first || !second) throw new Error("no foods");
    await client.from("recipes").delete().eq("title", TITLE).throwOnError();
    await client.from("products").delete().in("name", NEW).throwOnError();
    const known = (food: { id: string; name: string }) => ({
      ...food,
      measures: [],
      densityGPerMl: null,
    });
    const asked = (
      name: string,
      text: string,
      question: "which" | "amount",
      similar: { id: string; name: string },
    ) => {
      const newId = randomUUID();
      return {
        text,
        name,
        quantity: question === "which" ? 300 : null,
        unit: question === "which" ? ("g" as const) : ("piece" as const),
        gramsPerUnitEstimate: null,
        preparation: null,
        optional: false,
        food: known({ id: newId, name }),
        newFood: newFood({ id: newId, name }),
        similar: [known(similar)],
        question,
      };
    };
    const id = randomUUID();
    const draft: StoredDraft = {
      type: "recipe",
      recipes: [
        {
          id: randomUUID(),
          title: TITLE,
          shortTitle: null,
          servings: 3,
          totalMinutes: 20,
          slots: ["dinner"],
          tags: [],
          parts: [
            {
              id: randomUUID(),
              name: "",
              role: "mixed",
              lines: [
                asked("Black salsify", "300 g black salsify", "which", first),
                asked("Spelt flakes", "some spelt flakes", "amount", second),
              ],
            },
          ],
          steps: [{ title: null, text: "Cook it all.", minutes: null }],
          statedPerServing: [],
          protein: null,
        },
      ],
    };
    await client
      .from("imports")
      .insert({
        id,
        kind: "recipe",
        status: "ready",
        photo_ids: [randomUUID()],
        draft,
      })
      .throwOnError();
    await page.goto(`/imports/${id}`);

    await page
      .getByRole("button", { name: /Black salsify.*Which one/ })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("300 g black salsify")).toBeVisible();
    await checkLook(page);
    await expect(
      sheet.getByRole("button", { name: "Black salsify Keep" }),
    ).toBeVisible();
    await sheet.getByRole("button", { name: `${first.name} Use` }).click();
    await done(page);
    const list = rows(page, "Ingredients");
    await expect(page.getByText("Which one?")).toBeHidden();
    await expect(list.filter({ hasText: first.name })).toHaveCount(1);

    await page.getByRole("button", { name: /Spelt flakes.*How many/ }).click();
    await expect(sheet.getByText("some spelt flakes")).toBeVisible();
    await expect(sheet.getByRole("button", { name: /Keep/ })).toHaveCount(0);
    await checkLook(page);
    await sheet.getByRole("button", { name: `${second.name} Use` }).click();
    await done(page);
    // Which food is clear now, how many is not.
    await page.getByRole("button", { name: /How many/ }).click();
    // One tap answers it. For more than four there is the number, in pieces unless somebody says otherwise.
    await expect(sheet.getByRole("radio")).toHaveText(["1", "2", "3", "4"]);
    await expect(sheet.getByLabel("Unit")).toHaveValue("piece");
    await sheet.getByRole("radio", { name: "2" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText("How many?")).toBeHidden();

    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
    const { data: lines } = await client
      .from("recipe_ingredients")
      .select(
        "product_id, quantity, recipe_components!inner(recipes!inner(title))",
      )
      .eq("recipe_components.recipes.title", TITLE)
      .order("quantity")
      .throwOnError();
    expect(lines.map((l) => [l.product_id, l.quantity])).toEqual([
      [second.id, 2],
      [first.id, 300],
    ]);
    // Neither new food was wanted.
    const { data: made } = await client
      .from("products")
      .select("name")
      .in("name", NEW)
      .throwOnError();
    expect(made).toEqual([]);
    await client.from("recipes").delete().eq("title", TITLE).throwOnError();
    await client.from("imports").delete().eq("id", id).throwOnError();
  },
);

test("a new amount in a recipe reaches the step that says it", async ({
  page,
}) => {
  await page.goto(`/recipes/${dish.recipe}/edit`);
  // Only looked at: there is nothing to drop.
  await page
    .getByRole("button", { name: /Purple rice/ })
    .first()
    .click();
  await done(page);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  expect(await page.locator(".toast").count()).toBe(0);

  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page
    .getByRole("button", { name: /Purple rice/ })
    .first()
    .click();
  await page.getByLabel("How much").click();
  await page.getByLabel("How much").pressSequentially("450", { delay: 60 });
  await done(page);
  await expect(rows(page, "Steps").first()).toContainText(
    "Rinse 450 g purple rice.",
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  // Tonight's amounts, in the list and in the step.
  const amount = await rows(page, "Ingredients").first().innerText();
  await expect(rows(page, "Steps").first()).toContainText(
    `Rinse ${amount.split("\n")[0]} purple rice.`,
  );
});

/** What the database keeps for the plates. */
const riceOf = async () => {
  const { data } = await db
    .from("portions")
    .select("grams, planned_components!inner(name, planned_meal_id)")
    .eq("planned_components.planned_meal_id", dish.meal)
    .eq("planned_components.name", "Rice")
    .throwOnError();
  return data.map(({ grams }) => grams);
};

test("a changed recipe changes the pot and the plates of a planned meal", async ({
  page,
  context,
}) => {
  // Far ahead: today's dinner is left alone once its time is over.
  const later = addDays(todayIn("America/Los_Angeles"), 20);
  dish = await tonight(db, later);
  const change = async (grams: string) => {
    await page.goto(`/recipes/${dish.recipe}/edit`);
    await page
      .getByRole("button", { name: /Purple rice/ })
      .first()
      .click();
    await page.getByLabel("How much").click();
    await page.getByLabel("How much").pressSequentially(grams, { delay: 60 });
    await done(page);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  };
  await page.goto(`/plates/${dish.meal}`);
  await expect(table(page).nth(1)).toHaveText("Rice150 g300 g");

  // Written for 3 and eaten by 2, so two thirds of it are cooked.
  await change("450");
  await page.goto(`/cook/${dish.meal}`);
  await expect(page.getByText("Rinse 300 g purple rice.")).toBeVisible();
  await page.goto(`/plates/${dish.meal}`);
  await expect(table(page).nth(1)).toHaveText("Rice150 g150 g");

  await page.route("**/rpc/resize_meals", (route) =>
    route.fulfill({ status: 500, json: { message: "no" } }),
  );
  await change("600");
  await expect(page.locator(".toast")).toContainText(
    "Planned meals keep the old plates.",
  );
  await checkLook(page);
  await page.unroute("**/rpc/resize_meals");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".toast")).toBeHidden();
  await expect.poll(riceOf).toEqual([200, 200]);

  // The signal goes away right after the recipe was saved.
  await page.route("**/rpc/refresh_planned_nutrition", async (route) => {
    await context.setOffline(true);
    await route.fulfill({ status: 204 });
  });
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page
    .getByRole("button", { name: /Purple rice/ })
    .first()
    .click();
  await page.getByLabel("How much").click();
  await page.getByLabel("How much").pressSequentially("300", { delay: 60 });
  await done(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".toast")).toContainText(
    "Planned meals keep the old plates.",
  );
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  await expect.poll(riceOf).toEqual([100, 100]);
  await db.from("planned_meals").delete().eq("id", dish.meal).throwOnError();
});

test("the recipe asks how much until somebody says it", async ({ page }) => {
  const line = async () =>
    (
      await db
        .from("recipe_ingredients")
        .select("quantity, unit, grams, amount_open, products!inner(name)")
        .eq("products.name", "Sugar snaps")
        .single()
        .throwOnError()
    ).data;
  const asked = page.getByRole("link", { name: /Sugar snaps.*How much/ });
  const open = async () => {
    await page.getByRole("button", { name: /Sugar snaps.*How much/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  };
  const saved = async () => {
    await saveButton(page).click();
    await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  };
  await forgetHowMuch("Sugar snaps");
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/recipes/${dish.recipe}`);
  await expect(asked).toBeVisible();
  await checkLook(page);

  // One tap opens the line, also the second time.
  const field = page.getByRole("dialog").getByLabel("How much");
  for (const _ of [1, 2]) {
    await asked.click();
    await expect(field).toBeVisible();
    await done(page);
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(asked).toBeVisible();
  }

  // Another change, saved without an answer: it still asks.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Title").fill(`${TITLE}!`);
  await checkLook(page);
  await saved();
  await expect(asked).toBeVisible();
  expect(await line()).toMatchObject({ grams: null, amount_open: true });
  await page.reload();
  await expect(asked).toBeVisible();

  // "To taste" is an answer.
  await asked.click();
  await expect(field).toBeFocused();
  await expect(page.getByLabel("Unit")).toHaveValue("g");
  // Typed and wiped out again is no answer.
  await field.pressSequentially("20", { delay: 60 });
  await field.press("Backspace");
  await field.press("Backspace");
  await done(page);
  await open();
  await checkLook(page);
  await page.getByLabel("Unit").selectOption("to_taste");
  await done(page);
  await saved();
  await expect(
    rows(page, "Ingredients").filter({ hasText: "Sugar snaps" }),
  ).toHaveText("Sugar snaps");
  expect(await line()).toMatchObject({ grams: null, amount_open: false });

  // And so is a number.
  await forgetHowMuch("Sugar snaps");
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await open();
  await expect(field).toBeFocused();
  await page.keyboard.type("200", { delay: 60 });
  await done(page);
  await saved();
  await expect(
    rows(page, "Ingredients").filter({ hasText: "Sugar snaps" }),
  ).toHaveText(/^\d+ gSugar snapsto buy$/);
  expect(await line()).toMatchObject({
    quantity: 200,
    unit: "g",
    grams: 200,
    amount_open: false,
  });
});

test("How many? is answered with one tap, or with any other number", async ({
  page,
}) => {
  await db
    .from("products")
    .update({ aisle: "produce" })
    .eq("name", "Sugar snaps")
    .throwOnError();
  await forgetHowMuch("Sugar snaps");
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/recipes/${dish.recipe}`);
  await page.getByRole("link", { name: /Sugar snaps.*How many/ }).click();
  const sheet = page.getByRole("dialog");
  const choices = sheet.getByRole("radiogroup", { name: "How many?" });
  await expect(choices.getByRole("radio")).toHaveText(["1", "2", "3", "4"]);
  await expect(sheet.getByLabel("Unit")).toHaveValue("piece");
  await checkLook(page);
  // Another food does not say how many, so it is still asked. The tap on a number takes a typed food as well.
  await sheet.getByLabel("Another food").fill("purple rice");
  await done(page);
  await page.getByRole("button", { name: /Purple rice.*How many/ }).click();
  await sheet.getByLabel("Another food").fill("sugar snaps");
  await choices.getByRole("radio", { name: "3" }).click();
  await expect(sheet).toBeHidden();
  const line = rows(page, "Ingredients").filter({ hasText: "Sugar snaps" });
  await expect(line).toHaveText("3Sugar snaps");

  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("link", { name: /Sugar snaps.*How many/ }).click();
  // The choices stay where they are while a number is typed.
  await sheet.getByLabel("How much").click();
  await page.keyboard.type("12", { delay: 60 });
  await expect(choices.getByRole("radio")).toHaveCount(4);
  await done(page);
  await expect(line).toHaveText("12Sugar snaps");
  await saveButton(page).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  const { data } = await db
    .from("recipe_ingredients")
    .select("quantity, unit, amount_open, products!inner(name)")
    .eq("products.name", "Sugar snaps")
    .single()
    .throwOnError();
  expect(data).toMatchObject({
    quantity: 12,
    unit: "piece",
    amount_open: false,
  });
});

test("a recipe written down for twice as many cooks the same dinner", async ({
  page,
}) => {
  dish = await tonight(db, addDays(todayIn("America/Los_Angeles"), 20));
  const change = async (label: string, amount: string) => {
    await page.getByLabel(label).click();
    await page.getByLabel(label).pressSequentially(amount, { delay: 60 });
    await done(page);
    await expect(page.getByRole("dialog")).toBeHidden();
  };
  const cooked = async () => {
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
    await page.goto(`/cook/${dish.meal}`);
    await expect(step(page, "Cook the rice")).toBeVisible();
  };
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page.getByLabel("Title").fill(`${TITLE}!`);
  await cooked();
  // Written for 3 and eaten by 2.
  await expect(page.getByText("Rinse 200 g purple rice.")).toBeVisible();
  const plates = await riceOf();
  const pot = async () =>
    (
      await db
        .from("planned_components")
        .select("cooked_g")
        .eq("planned_meal_id", dish.meal)
        .eq("name", "Rice")
        .single()
        .throwOnError()
    ).data.cooked_g;
  expect(await pot()).toBeCloseTo(
    plates.reduce((a, b) => a + b, 0),
    -1,
  );

  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page.getByLabel("Title").fill(TITLE);
  for (const [name, amount] of [
    ["Purple rice", "600"],
    ["Almond cream", "800"],
    ["Sugar snaps", "400"],
  ] as const) {
    await rows(page, "Ingredients").filter({ hasText: name }).click();
    await change("How much", amount);
  }
  await page.getByRole("button", { name: "25 minutes" }).click();
  await change("For how many", "6");
  await cooked();
  await expect(page.getByText("Rinse 200 g purple rice.")).toBeVisible();
  expect(await riceOf()).toEqual(plates);
  expect(await pot()).toBeCloseTo(
    plates.reduce((a, b) => a + b, 0),
    -1,
  );
  await db.from("planned_meals").delete().eq("id", dish.meal).throwOnError();
});

// ---- two people change one recipe ---------------------------------------------------------------------------------------

/** What the database keeps. */
const savedRecipe = async () => {
  const { data } = await db
    .from("recipes")
    .select("title, steps")
    .eq("id", dish.recipe)
    .single()
    .throwOnError();
  return { title: data.title, steps: JSON.stringify(data.steps) };
};
const CHANGED = "This recipe was changed on the other phone.";
const LEMON = "Serve with a slice of lemon.";
const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });
/** The other phone adds a step and saves. */
const addsLemon = async (phone: Page) => {
  await phone.goto(`/recipes/${dish.recipe}/edit`);
  await add(phone, "Add a step", LEMON);
  await saveButton(phone).click();
  await expect(phone).toHaveURL(`/recipes/${dish.recipe}`);
  expect((await savedRecipe()).steps).toContain(LEMON);
};

test("two phones change one recipe: the later one is told, and nobody loses a word", async ({
  page,
  secondPhone,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page.getByLabel("Title").fill("My snaps");
  await addsLemon(secondPhone);
  await saveButton(page).click();
  const opensNew = page.getByRole("button", { name: "Open the new version" });
  await expect(
    page.getByText(CHANGED).or(step(page, "My snaps")),
  ).toBeVisible();
  const kept = await savedRecipe();
  expect(kept.steps).toContain(LEMON);
  expect(kept.title).toBe(TITLE);
  // What was typed is still there, and there is nothing to save it over the other's.
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("My snaps");
  await expect(saveButton(page)).toHaveCount(0);
  await checkLook(page);

  await opensNew.click();
  await expect(page.getByLabel("Title")).toHaveValue(TITLE);
  await expect(rows(page, "Steps").filter({ hasText: LEMON })).toBeVisible();
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  await checkLook(page);
  // To look something up: back to the own words, and to the new version again with what was typed there.
  await page.getByLabel("Title").fill("My snaps, second try");
  await page.getByRole("button", { name: "Your version" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("My snaps");
  await expect(page.getByText(CHANGED)).toBeVisible();
  await opensNew.click();
  await expect(page.getByLabel("Title")).toHaveValue("My snaps, second try");
  await saveButton(page).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  const both = await savedRecipe();
  expect(both.title).toBe("My snaps, second try");
  expect(both.steps).toContain(LEMON);
  // Saved, so the version that was set aside is gone.
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("My snaps, second try");
  await expect(page.getByRole("button", { name: "Your version" })).toHaveCount(
    0,
  );
});

test("a refused save leaves no new food behind", async ({
  page,
  secondPhone,
}) => {
  const foods = () =>
    db.from("products").select("id").eq("name", "Blue fenugreek");
  const cleared = () =>
    db.from("products").delete().eq("name", "Blue fenugreek").throwOnError();
  const typesNewFood = async () => {
    const field = page.getByLabel("Add an ingredient").first();
    await field.fill("5 g blue fenugreek");
    await field.press("Enter");
  };
  await cleared();
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await typesNewFood();
  await addsLemon(secondPhone);
  await saveButton(page).click();
  await expect(page.getByText(CHANGED)).toBeVisible();
  expect((await foods().throwOnError()).data).toEqual([]);

  // With the other's version it is one save: the recipe and its food.
  await page.getByRole("button", { name: "Open the new version" }).click();
  await typesNewFood();
  await saveButton(page).click();
  await expect(page).toHaveURL(`/recipes/${dish.recipe}`);
  await expect(
    rows(page, "Ingredients").filter({ hasText: "Blue fenugreek" }),
  ).toBeVisible();
  expect((await foods().throwOnError()).data).toHaveLength(1);
  await db
    .from("recipe_ingredients")
    .delete()
    .in(
      "product_id",
      (await foods().throwOnError()).data.map(({ id }) => id),
    )
    .throwOnError();
  await cleared();
});

test("two saves at the same moment: one of them is refused", async () => {
  const other = (await signIn("cook", 2)).client;
  const { data: recipe } = await db
    .from("recipes")
    .select(
      "id, title, servings, slots, steps, version, recipe_components (id, name, role, recipe_ingredients (product_id, grams, unit))",
    )
    .eq("id", dish.recipe)
    .single()
    .throwOnError();
  const { version, recipe_components, ...rest } = recipe;
  let seen = version;
  // One lucky pass proves little.
  for (let round = 0; round < 15; round++) {
    const versions = [randomUUID(), randomUUID()] as const;
    const save = (client: Client, mine: string) =>
      client.rpc("save_recipe", {
        p: {
          ...rest,
          components: recipe_components.map(
            ({ recipe_ingredients: ingredients, ...part }) => ({
              ...part,
              ingredients,
            }),
          ),
          seen_version: seen,
          version: mine,
        },
      });
    const answers = await Promise.all([
      save(db, versions[0]),
      save(other, versions[1]),
    ]);
    const codes = answers.map(({ error }) => error?.code ?? "saved");
    expect(codes.toSorted()).toEqual(["P0010", "saved"]);
    seen = versions[codes.indexOf("saved")] ?? seen;
  }
});

test("changes left lying around do not overwrite a newer recipe", async ({
  page,
  secondPhone,
}) => {
  await page.goto(`/recipes/${dish.recipe}`);
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Title").fill("My snaps");
  await page.goBack();
  await expect(step(page, TITLE)).toBeVisible();
  await addsLemon(secondPhone);
  // The recipe page fetches the other's version. The changes are still those of the older one.
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await expect(page.getByText(LEMON)).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("My snaps");
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  // Typing on does not make them any newer.
  await page.getByLabel("Title").fill("My own snaps");
  // Cancel drops them, and Undo brings them back as old as they were.
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("My own snaps");
  await expect(page.getByText(CHANGED)).toBeVisible();
  expect((await savedRecipe()).title).toBe(TITLE);
});

test("a save whose answer got lost is nobody else's change", async ({
  page,
}) => {
  test.slow(); // an unreadable recipe is asked for again for seven seconds
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await page.getByLabel("Title").fill("My snaps");
  await page.route("**/rpc/save_recipe", async (route) => {
    await route.fetch();
    await route.fulfill({ status: 403, json: { code: "42501", message: "" } });
  });
  // The phone cannot look what became of it either.
  const reading = `**/rest/v1/recipes?*id=eq.${dish.recipe}*`;
  await page.route(reading, (route) => route.abort());
  await saveButton(page).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  expect((await savedRecipe()).title).toBe("My snaps");
  await page.unroute("**/rpc/save_recipe");
  await page.getByLabel("Title").fill("My snaps again");
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  await saveButton(page).click();
  await expect(step(page, "My snaps again")).toBeVisible();
  expect((await savedRecipe()).title).toBe("My snaps again");
  // Nor does the next change start from what the phone could read last.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Title").fill("My snaps, once more");
  await saveButton(page).click();
  await expect(step(page, "My snaps, once more")).toBeVisible();
  await page.unroute(reading);
  expect((await savedRecipe()).title).toBe("My snaps, once more");
});

recipesTest("saving a recipe keeps its parts", async ({ page }) => {
  const { client } = await signIn("recipes");
  const parts = async (recipe: string) =>
    (
      await client
        .from("recipe_components")
        .select("id, name, role, position")
        .eq("recipe_id", recipe)
        .order("position")
        .throwOnError()
    ).data;
  const { data: second } = await client
    .from("recipe_components")
    .select("recipe_id")
    .gt("position", 0)
    .limit(1)
    .single()
    .throwOnError();
  const id = second.recipe_id;
  const before = await parts(id);
  expect(before.length).toBeGreaterThan(1);
  await page.goto(`/recipes/${id}/edit`);
  await expect(page.getByLabel("Title")).toBeVisible();
  await checkLook(page);
  await rows(page, "Ingredients").first().click();
  await checkLook(page);
  await done(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`/recipes/${id}$`));
  expect(await parts(id)).toEqual(before);
});

// ---- nothing there yet, and a small phone -------------------------------------------------------------------------------

emptyTest("no recipes yet", async ({ page }) => {
  await page.goto("/recipes");
  await expect(page.getByRole("textbox")).toBeVisible();
  await checkLook(page);
  await page.goto(`/recipes/${randomUUID()}`);
  await expect(page.getByText("This recipe is gone.")).toBeVisible();
  await page.goto(`/cook/${randomUUID()}`);
  await expect(page.getByText("This meal is no longer planned.")).toBeVisible();
  await checkLook(page);
});

test("everything fits on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/recipes");
  await expect(page.locator("main a.row").first()).toBeVisible();
  await checkLook(page);
  await page.goto(`/recipes/${dish.recipe}/edit`);
  await expect(page.getByLabel("Title")).toHaveValue(TITLE);
  await checkLook(page);
  for (const name of ["Rice", "300 g", "1 Rinse", "25 minutes"]) {
    await page.getByRole("button", { name }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await checkLook(page);
    await done(page);
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  await page.goto(`/recipes/${dish.recipe}`);
  await expect(step(page, TITLE)).toBeVisible();
  await checkLook(page);
  await page.goto(`/cook/${dish.meal}`);
  await expect(step(page, "Cook the rice")).toBeVisible();
  await page.getByRole("button", { name: "Start timer, 12:00" }).click();
  await next(page).click();
  await checkLook(page);
  await expect(next(page)).toBeInViewport({ ratio: 1 });
  await page.goto(`/plates/${dish.meal}`);
  await expect(table(page).nth(1)).toHaveText("Rice150 g300 g");
  await checkLook(page);
});
