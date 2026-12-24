import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { readHousehold } from "../src/features/household/read-household";
import { resizePlannedMeals } from "../src/features/meals/resize-meals";
import { loadDayOfPlates } from "../src/features/nutrition/load-plates";
import { missingOn, plateOf } from "../src/features/nutrition/plates";
import { addDays, todayIn } from "../src/lib/dates";
import {
  DAY,
  PRODUCTS,
  type ProductKey,
  RECIPES,
  type SeedProduct,
} from "../tests/database/sample";
import { type Client, signIn } from "../tests/support/local";
import { checkLook, textOutsideNutrition } from "./look";
import { expect, signedInTest } from "./test";

const test = signedInTest("nutrition");
const today = todayIn("America/Los_Angeles");
const yesterday = addDays(today, -1);
const NAMES = { adult1: "Adult 1", adult2: "Adult 2", teen: "Teen" } as const;
type Who = keyof typeof NAMES;
const WHO: Who[] = ["adult1", "adult2", "teen"];

const KEYS = Object.keys(PRODUCTS) as ProductKey[];
const withBasil = Object.values(RECIPES).find((recipe) =>
  recipe.components.some((part) =>
    part.ingredients.some(([key]) => key === "basil"),
  ),
) as (typeof RECIPES)[keyof typeof RECIPES];
const sample = (key: ProductKey): SeedProduct => PRODUCTS[key];
const yieldOf = (key: ProductKey) => sample(key).cookYield ?? 1;

let db: Client;
let ids: Record<Who, string>;

/** The household as it was filled: nothing recorded, the first targets, portions that fit them. */
async function reset() {
  await db
    .from("intake_meals")
    .delete()
    .gte("date", "2000-01-01")
    .throwOnError();
  await db
    .from("planned_meals")
    .update({ status: "planned" })
    .eq("status", "cooked")
    .throwOnError();
  await db
    .from("planned_meals")
    .delete()
    .eq("title", "Extra day")
    .throwOnError();
  await db.from("recipes").delete().eq("title", "Extra recipe").throwOnError();
  await db.from("eaters").delete().eq("name", "Extra person").throwOnError();
  await db.from("products").delete().eq("name", "Extra food").throwOnError();
  await db
    .from("recipes")
    .update({ short_title: null })
    .eq("short_title", "Short name")
    .throwOnError();
  for (const who of WHO) {
    const { day } = DAY[who];
    await db
      .from("eater_targets")
      .delete()
      .eq("eater_id", ids[who])
      .throwOnError();
    await db
      .from("eater_targets")
      .insert({
        eater_id: ids[who],
        effective_from: addDays(today, -60),
        kcal_min: day.kcalMin,
        kcal_target: day.kcalTarget,
        kcal_max: day.kcalMax,
        protein_g: day.proteinG,
      })
      .throwOnError();
  }
  // The sample marks a pot as weighed when its recipe knows the weight. Weighed meals keep their portions, and nobody weighed these.
  await db
    .from("planned_components")
    .update({ cooked_g_measured: false })
    .eq("cooked_g_measured", true)
    .throwOnError();
  await resizePlannedMeals(db, await readHousehold(db), today);
}

test.beforeEach(async ({ context }) => {
  await context.pages(); // the household is filled first
  ({ client: db } = await signIn("nutrition", 1));
  const { data } = await db.from("eaters").select("id, name").throwOnError();
  const idOf = (who: Who) =>
    data.find(({ name }) => name === NAMES[who])?.id ?? "";
  ids = { adult1: idOf("adult1"), adult2: idOf("adult2"), teen: idOf("teen") };
  await reset();
});
test.afterAll(reset);

// ---- the same numbers, worked out a second time ----------------------------------------------------------------------
// From the raw ingredients of the sample recipes and the grams on each plate. None of the app's sums or database functions.

type Sum = { kcal: number; protein: number; carbs: number; fat: number };
const ZERO: Sum = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const plus = (a: Sum, b: Sum): Sum => ({
  kcal: a.kcal + b.kcal,
  protein: a.protein + b.protein,
  carbs: a.carbs + b.carbs,
  fat: a.fat + b.fat,
});
const food = (key: ProductKey, grams: number): Sum => {
  const { per100, fiberG = 0 } = sample(key);
  if (!per100) return ZERO;
  const x = grams / 100;
  return {
    kcal: per100.kcal * x,
    protein: per100.proteinG * x,
    carbs: (per100.carbsG + fiberG) * x,
    fat: per100.fatG * x,
  };
};
type Meal = {
  sum: Sum;
  foods: Map<string, number>;
  estimate: boolean;
  /** Grams of food without nutrition. */
  missing: number;
  changed?: boolean;
};
/** A teen's normal lunch: 35% of 2,500 kcal, 15% of it from protein. The same numbers as in data-model.md, section 5. */
const LUNCH_ELSEWHERE: Meal = {
  sum: { kcal: 880, protein: 33, carbs: Number.NaN, fat: Number.NaN },
  foods: new Map([["Meals elsewhere", 33]]),
  estimate: true,
  missing: 0,
};

/** Every planned meal of one person between two days, by "date slot". */
async function mealsOf(
  who: Who,
  from: string,
  to: string,
): Promise<Map<string, Meal>> {
  const { data: rows } = await db
    .from("planned_meal_eaters")
    .select(
      "date, slot, status, portions(grams, planned_components(name)), planned_boosters(grams, products(name)), planned_meals!inner(title)",
    )
    .eq("eater_id", ids[who])
    .gte("date", from)
    .lte("date", to)
    .throwOnError();
  const meals = new Map<string, Meal>();
  for (const row of rows) {
    const at = `${row.date} ${row.slot}`;
    if (row.status === "away") {
      meals.set(at, LUNCH_ELSEWHERE);
      continue;
    }
    const recipe = Object.values(RECIPES).find(
      ({ title }) => title === row.planned_meals.title,
    );
    const meal: Meal = {
      sum: ZERO,
      foods: new Map(),
      estimate: false,
      missing: 0,
    };
    const eat = (key: ProductKey, grams: number) => {
      const sum = food(key, grams);
      const { name } = PRODUCTS[key];
      meal.sum = plus(meal.sum, sum);
      meal.foods.set(name, (meal.foods.get(name) ?? 0) + sum.protein);
      if (!sample(key).per100) meal.missing += grams;
    };
    for (const { grams, planned_components: part } of row.portions) {
      const component = recipe?.components.find(
        ({ name }) => name === part.name,
      );
      if (!component) throw new Error(`No part ${part.name}`);
      const list = component.ingredients as [
        ProductKey,
        number,
        ...unknown[],
      ][];
      const cooked =
        "cookedWeightG" in component
          ? component.cookedWeightG
          : list.reduce((sum, [key, raw]) => sum + raw * yieldOf(key), 0);
      for (const [key, raw] of list) eat(key, (raw * grams) / cooked);
    }
    for (const { grams, products } of row.planned_boosters) {
      const key = KEYS.find((k) => PRODUCTS[k].name === products.name);
      if (!key) throw new Error(`No sample food ${products.name}`);
      eat(key, grams);
    }
    meals.set(at, meal);
  }
  return meals;
}

const pastMeals = (who: Who) => mealsOf(who, "2000-01-01", yesterday);

type DaySum = Omit<Meal, "foods"> & { date: string };
/** From 15 g on, food without nutrition can matter. */
const isAtLeast = (day: DaySum) => day.missing >= 15;
function perDay(meals: Map<string, Meal>, from: string, to: string): DaySum[] {
  const days = new Map<string, DaySum>();
  for (const [at, meal] of meals) {
    const date = at.slice(0, 10);
    if (date < from || date > to) continue;
    const day = days.get(date);
    days.set(date, {
      date,
      sum: plus(day?.sum ?? ZERO, meal.sum),
      estimate: (day?.estimate ?? false) || meal.estimate,
      missing: (day?.missing ?? 0) + meal.missing,
    });
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
const mean = (list: number[]) =>
  list.reduce((sum, n) => sum + n, 0) / list.length;
const tens = (n: number) => (Math.round(n / 10) * 10).toLocaleString("en-US");

const open = async (page: Page, who: Who, more = "") => {
  await page.goto(`/nutrition?person=${ids[who]}${more}`);
  await expect(page.getByRole("link", { name: NAMES[who] })).toHaveAttribute(
    "aria-current",
    "page",
  );
};
/** The page that is shown. Next keeps the pages before it in the document, hidden. */
const shown = (page: Page) => page.locator("main:visible");
/** The number on the right of a row, such as "Carbs" or "Eggs". */
const fact = (page: Page, name: string) =>
  shown(page)
    .locator(".row", { has: page.getByText(name, { exact: true }) })
    .locator("span")
    .last();

/** Everything on the page about one person, against the second calculation. */
async function checkNumbers(
  page: Page,
  meals: Map<string, Meal>,
  from: string,
  to: string,
) {
  const days = perDay(meals, from, to);
  const plusSign = days.some(isAtLeast) ? "+" : "";
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
    `${plusSign ? "At least " : ""}${Math.round(mean(days.map((d) => d.sum.protein)))} g of protein a day`,
  );
  await expect(
    page.getByText("On average. Each bar is one day’s protein in grams.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(fact(page, "Calories a day")).toHaveText(
    `${tens(mean(days.map((d) => d.sum.kcal)))}${plusSign}`,
  );
  const exact = days.filter((day) => !day.estimate);
  for (const [name, key] of [
    ["Carbs", "carbs"],
    ["Fat", "fat"],
  ] as const)
    if (exact.length < 4)
      await expect(shown(page).getByText(name, { exact: true })).toHaveCount(0);
    else
      await expect(fact(page, name)).toHaveText(
        `${Math.round(mean(exact.map((d) => d.sum[key])))}${plusSign} g`,
      );

  const inRange = [...meals].filter(
    ([at]) => at.slice(0, 10) >= from && at.slice(0, 10) <= to,
  );
  const foods = new Map<string, number>();
  for (const [, meal] of inRange)
    for (const [name, protein] of meal.foods)
      foods.set(name, (foods.get(name) ?? 0) + protein);
  const total = [...foods.values()].reduce((sum, n) => sum + n, 0);
  const largest = [...foods].sort(([, a], [, b]) => b - a);
  const rest = largest.slice(5).reduce((sum, [, n]) => sum + n, 0);
  const rows = shown(page)
    .locator("section", { hasText: "Where the protein came from" })
    .locator(".row");
  await expect(rows).toHaveCount(6);
  let sum = 0;
  for (const [i, [name, protein]] of [
    ...largest.slice(0, 5),
    ["Everything else", rest] as const,
  ].entries()) {
    const [shownName, percent] = (await rows.nth(i).innerText()).split("\n");
    expect(shownName).toBe(name);
    expect(
      Math.abs(Number(percent?.replace("%", "")) - (protein * 100) / total),
      name,
    ).toBeLessThan(1);
    sum += Number(percent?.replace("%", ""));
  }
  expect(sum).toBe(100);

  const estimated = inRange.filter(([, meal]) => meal.estimate).length;
  const changed = inRange.filter(([, meal]) => meal.changed).length;
  const parts = [
    `${inRange.length - estimated - changed} as planned`,
    changed ? `${changed} changed` : "",
    estimated ? `${estimated} estimated` : "",
  ].filter(Boolean);
  const line =
    parts.length === 1
      ? `${inRange.length} meals, all as planned.`
      : `${inRange.length} meals: ${parts.join(", ")}.`;
  await expect(page.getByText(line, { exact: true })).toBeVisible();
}

const WEEK = addDays(today, -7);
const longDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  });

// ---- the page --------------------------------------------------------------------------------------------------------

for (const who of WHO)
  test(`every number of ${NAMES[who]}'s week and month is right`, async ({
    page,
  }) => {
    const meals = await pastMeals(who);
    await open(page, who);
    await checkNumbers(page, meals, WEEK, yesterday);
    const week = perDay(meals, WEEK, yesterday);
    const bars = shown(page).locator("ol").getByRole("link");
    await expect(bars).toHaveCount(week.length);
    for (const [i, day] of week.entries()) {
      const { date, sum, estimate } = day;
      const atLeast = isAtLeast(day);
      const protein = Math.round(sum.protein);
      await expect(bars.nth(i)).toHaveAccessibleName(
        `${longDay(date)}: ${atLeast ? "at least " : ""}${protein} g of protein${estimate ? ", estimate" : ""}`,
      );
      await expect(bars.nth(i)).toContainText(
        `${protein}${atLeast ? "+" : ""}`,
      );
    }
    await expect(page.getByText("Estimate", { exact: true })).toHaveCount(
      week.some((day) => day.estimate) ? 1 : 0,
    );
    await checkLook(page, { nutrition: true });

    await page.getByRole("link", { name: "Month" }).click();
    await expect(page.getByRole("link", { name: "Week" })).toBeVisible();
    await checkNumbers(page, meals, addDays(today, -28), yesterday);
    await checkLook(page, { nutrition: true });
  });

test("protein_sources adds up to day_totals for every person and day", async ({
  page: _,
}) => {
  for (const who of WHO)
    for (let ago = 0; ago <= 12; ago++) {
      const range = {
        p_from: addDays(today, -ago),
        p_to: addDays(today, -ago),
        p_eater_id: ids[who],
      };
      const [foods, total] = await Promise.all([
        db.rpc("protein_sources", range).throwOnError(),
        db.rpc("day_totals", range).single().throwOnError(),
      ]);
      expect(
        foods.data.reduce((sum, row) => sum + row.protein_g, 0),
      ).toBeCloseTo(total.data.protein_g ?? 0, 6);
    }
});

test("an adult has a goal and, from 14 past days on, a usual range", async ({
  page,
}) => {
  const days = perDay(await pastMeals("adult1"), "2000-01-01", yesterday);
  await open(page, "adult1");
  await expect(page.getByText("Adult 1’s own goal is 150 g.")).toBeVisible();
  if (days.length < 14)
    await expect(shown(page)).not.toContainText(/usually|so far/i);

  // 14 more days, before the first one: 60 g, 63 g, 66 g ... 99 g of protein, all from eggs (12.6%).
  const { data: egg } = await db
    .from("products")
    .select("id")
    .eq("name", PRODUCTS.egg.name)
    .single()
    .throwOnError();
  const first = days[0]?.date ?? today;
  const added = Array.from({ length: 14 }, (_, i) => 60 + 3 * i);
  const meals = added.map((protein, i) => ({
    id: randomUUID(),
    date: addDays(first, -1 - i),
    slot: "dinner",
    title: "Extra day",
    eaters: [{ eater_id: ids.adult1 }],
    boosters: [
      {
        eater_id: ids.adult1,
        product_id: egg.id,
        grams: Math.round((protein / 12.6) * 1000) / 10,
      },
    ],
  }));
  await db.rpc("save_plan", { p_meals: meals }).throwOnError();
  await page.reload();
  // A sixth of the days is below the range and a sixth above it.
  const sorted = [...added, ...days.map((day) => day.sum.protein)].sort(
    (a, b) => a - b,
  );
  const outside = Math.floor(sorted.length / 6);
  const low = Math.floor((sorted.at(outside) ?? 0) / 5) * 5;
  const high = Math.ceil((sorted.at(-1 - outside) ?? 0) / 5) * 5;
  await expect(
    page.getByText(`Usually ${low} to ${high} g. Adult 1’s own goal is 150 g.`),
  ).toBeVisible();

  // The weeks before can be opened, until the first known day.
  for (let week = 1; week <= 3; week++) {
    await page.getByRole("link", { name: "Earlier" }).click();
    const from = addDays(WEEK, -7 * week);
    await page.waitForURL(new RegExp(`from=${from}`));
    // Days with only a dinner pull the average down, so the sentence says "at least".
    const proteins = [
      ...days.map(({ date, sum }) => ({ date, protein: sum.protein })),
      ...added.map((protein, i) => ({ date: addDays(first, -1 - i), protein })),
    ].filter(({ date }) => date >= from && date <= addDays(from, 6));
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
      `At least ${Math.round(mean(proteins.map((day) => day.protein)))} g of protein a day`,
    );
  }
  await expect(page.getByRole("link", { name: "Later" })).toBeVisible();
  // The first known day. Only its dinner is known, so it is "at least".
  await expect(
    shown(page).locator("ol").getByRole("link").first(),
  ).toHaveAccessibleName(
    `${longDay(addDays(first, -14))}: at least 99 g of protein`,
  );
  await checkLook(page, { nutrition: true });
});

test("lowest amounts are not a goal: the teen gets plain numbers", async ({
  page,
}) => {
  await open(page, "teen");
  for (const words of [/goal/i, /usual/i, /range/i, /\b55\b/, /2,[25]00/])
    await expect(shown(page)).not.toContainText(words);
});

test("a starting value is never called a goal", async ({ page }) => {
  await db
    .from("eater_targets")
    .update({
      kcal_min: 1850,
      kcal_target: 2000,
      kcal_max: 2150,
      protein_g: 100,
    })
    .eq("eater_id", ids.adult1)
    .throwOnError();
  await open(page, "adult1");
  await expect(shown(page)).not.toContainText("goal");
  // Until these numbers are somebody's own, the way to them is near the top, on every phone without scrolling.
  const planner = page.getByRole("link", { name: "What the planner uses" });
  const above = async () => {
    const link = await planner.boundingBox();
    const chart = await shown(page).locator("ol").boundingBox();
    if (!link || !chart) throw new Error("No link or no chart");
    return link.y < chart.y;
  };
  await expect(planner).toHaveCount(1);
  expect(await above()).toBe(true);
  await checkLook(page, { nutrition: true });
  await planner.click();
  await expect(page.getByText("starting value")).toHaveCount(1);
  await open(page, "adult2");
  await expect(planner).toHaveCount(1);
  expect(await above()).toBe(false);
});

test("nobody makes up numbers for a person who has none", async ({ page }) => {
  await db
    .from("eater_targets")
    .delete()
    .eq("eater_id", ids.adult1)
    .throwOnError();
  await page.goto("/targets");
  await expect(page.getByLabel("Adult 1: Calories")).toHaveValue("");
  await expect(page.getByLabel("Adult 1: Protein")).toHaveValue("");
  await expect(page.getByLabel("Adult 2: Protein")).not.toHaveValue("");
  await expect(page.getByText("starting value")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
});

/** One person's record for a meal, the way "Something was different" writes it. */
async function record(
  who: Who,
  date: string,
  slot: string,
  status: string,
  items: { [key: string]: string | number }[] = [],
) {
  const { data: meal } = await db
    .from("planned_meals")
    .select("id, recipe_id, title, date, slot, status")
    .eq("date", date)
    .eq("slot", slot)
    .single()
    .throwOnError();
  const { data } = await db
    .rpc("record_intake", {
      p_meal_id: meal.id,
      p_expected: meal,
      p_entries: [{ eater_id: ids[who], status, items }],
    })
    .throwOnError();
  expect(data).toBe("recorded");
}

test("today is left out until it is over", async ({ page }) => {
  await open(page, "adult1");
  const before = await shown(page).innerText();
  await record("adult1", today, "lunch", "as_planned");
  await page.reload();
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  expect(await shown(page).innerText()).toBe(before);
});

test("a day opens into its meals: skipped, changed and guessed", async ({
  page,
}) => {
  const meals = await pastMeals("adult1");
  const { data: egg } = await db
    .from("products")
    .select("id")
    .eq("name", PRODUCTS.egg.name)
    .single()
    .throwOnError();
  await record("adult1", yesterday, "breakfast", "skipped");
  await record("adult1", yesterday, "lunch", "changed", [
    { product_id: egg.id, grams: 200 },
  ]);
  await record("adult1", yesterday, "dinner", "elsewhere");
  const lunch = food("egg", 200);
  meals.set(`${yesterday} breakfast`, {
    sum: ZERO,
    foods: new Map(),
    estimate: false,
    missing: 0,
    changed: true,
  });
  meals.set(`${yesterday} lunch`, {
    sum: lunch,
    foods: new Map([[PRODUCTS.egg.name, lunch.protein]]),
    estimate: false,
    missing: 0,
    changed: true,
  });
  // A normal dinner: 40% of 2,400 kcal, 15% of it from protein.
  meals.set(`${yesterday} dinner`, {
    sum: { kcal: 960, protein: 36, carbs: Number.NaN, fat: Number.NaN },
    foods: new Map([["Meals elsewhere", 36]]),
    estimate: true,
    missing: 0,
  });
  await open(page, "adult1");
  await checkNumbers(page, meals, WEEK, yesterday);
  await expect(
    page.getByText("21 meals: 18 as planned, 2 changed, 1 estimated."),
  ).toBeVisible();
  await checkLook(page, { nutrition: true });
  const total = Math.round(lunch.protein + 36);
  const name = `${longDay(yesterday)}: ${total} g of protein, estimate`;
  await page.getByRole("link", { name }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    longDay(yesterday),
  );
  const row = (n: number) => shown(page).locator("button.row").nth(n);
  const { data: planned } = await db
    .from("planned_meals")
    .select("slot, title, recipe_id")
    .eq("date", yesterday)
    .throwOnError();
  const dish = (slot: string) =>
    planned.find((meal) => meal.slot === slot)?.title ?? "missing";
  // A dish with a short name shows only that, as in every list.
  await expect(row(1)).toContainText(dish("lunch"));
  const lunchRecipe = planned.find(({ slot }) => slot === "lunch")?.recipe_id;
  await db
    .from("recipes")
    .update({ short_title: "Short name" })
    .eq("id", lunchRecipe ?? "missing")
    .throwOnError();
  await page.reload();
  await expect(row(1)).toContainText("Short name");
  await expect(row(1)).not.toContainText(dish("lunch"));
  await expect(row(0)).toHaveText(`${dish("breakfast")}Ate nothing`);
  await expect(row(1)).toContainText("Changed");
  // Nothing on the left: a number there would read as grams of food.
  await expect(row(1).locator(".left")).toBeEmpty();
  await expect(row(1)).toContainText(
    `${Math.round(lunch.protein)} g protein, ${tens(lunch.kcal)} kcal, ${Math.round(lunch.carbs)} g carbs, ${Math.round(lunch.fat)} g fat`,
  );
  await expect(row(2)).toContainText("Elsewhere");
  await expect(row(2)).not.toContainText(dish("dinner"));
  // 960 kcal, 25% less and more, 10% to 20% of it from protein
  await expect(row(2)).toContainText("Estimate");
  await expect(row(2)).toContainText("18 to 60 g protein, 720 to 1,200 kcal");
  const sum = shown(page).locator("div.row", { hasText: "Protein" });
  await expect(sum).toContainText(`${total} g`);
  await expect(sum).toContainText(
    `Estimate, ${Math.round(lunch.protein + 18)} to ${Math.round(lunch.protein + 60)} g`,
  );
  // A day with a guess has no carbs and no fat.
  await expect(
    shown(page).locator("div.row", { hasText: "Carbs" }),
  ).toHaveCount(0);
  await checkLook(page, { nutrition: true });

  await page.getByRole("link", { name: "Teen" }).click();
  await expect(page.getByRole("link", { name: "Teen" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    longDay(yesterday),
  );
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("link", { name: "Teen" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("a little food without nutrition changes nothing; from 15 g a day, all together, the day is at least", async ({
  page,
}) => {
  const { data: basil } = await db
    .from("products")
    .select("id")
    .eq("name", PRODUCTS.basil.name)
    .single()
    .throwOnError();
  const days = perDay(await pastMeals("adult1"), WEEK, yesterday);
  const day = days.find(({ missing }) => missing === 0);
  if (!day) throw new Error("No day without basil in the last week");
  const eat = async (slot: string, grams: number) => {
    const { data: planned } = await db
      .from("planned_components")
      .select("id, portions!inner(eater_id, grams), planned_meals!inner(date)")
      .eq("planned_meals.date", day.date)
      .eq("planned_meals.slot", slot)
      .eq("portions.eater_id", ids.adult1)
      .throwOnError();
    await record("adult1", day.date, slot, "changed", [
      ...planned.map(({ id, portions }) => ({
        planned_component_id: id,
        grams: portions[0]?.grams ?? 0,
      })),
      { product_id: basil.id, grams },
    ]);
  };
  const sentence = page.getByRole("heading", { level: 2 }).first();
  const bar = shown(page)
    .locator("ol")
    .getByRole("link", { name: longDay(day.date) });

  // 5 + 5 + 4.9 g
  await eat("breakfast", 5);
  await eat("lunch", 5);
  await eat("dinner", 4.9);
  await open(page, "adult1");
  await expect(sentence).toHaveText(/^\d+ g of protein a day$/);
  await expect(
    shown(page).locator("div.row", { hasText: PRODUCTS.basil.name }),
  ).toContainText("Photo of the label");
  await expect(shown(page)).not.toContainText(/at least|\d\+/i);
  // It is still on the list.
  await expect(shown(page).getByText(PRODUCTS.basil.name)).toBeVisible();
  await bar.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    longDay(day.date),
  );
  await expect(shown(page)).not.toContainText(/at least|\d\+/i);

  // 5 + 5 + 5 g: each of them is small.
  await eat("dinner", 5);
  await open(page, "adult1");
  await expect(sentence).toHaveText(/^At least \d+ g of protein a day$/);
  await expect(bar).toHaveAccessibleName(/: at least \d+ g of protein$/);
  await expect(
    shown(page)
      .locator("ol")
      .getByRole("link", { name: /at least/ }),
  ).toHaveCount(1);
  await bar.click();
  await expect(
    page.getByText("+ At least: some food has no nutrition yet"),
  ).toBeVisible();
  await checkLook(page, { nutrition: true });
});

test("a tap on a meal corrects it, and the day follows", async ({ page }) => {
  const lunch = (await pastMeals("adult1")).get(`${yesterday} lunch`);
  const other = (await pastMeals("adult2")).get(`${yesterday} lunch`);
  if (!lunch || !other) throw new Error("No lunch yesterday");
  await page.goto(`/nutrition/${yesterday}?person=${ids.adult1}`);
  const row = shown(page).locator("button.row").nth(1);
  await expect(row).toContainText(
    `${Math.round(lunch.sum.protein)} g protein,`,
  );
  await row.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: /^Adult 1/ })).toBeVisible();
  await checkLook(page, { nutrition: true });
  await sheet.getByRole("button", { name: /^Adult 1/ }).click();
  await sheet.getByRole("radio", { name: "Nothing" }).click();
  await expect(row).toContainText("Ate nothing");
  await expect(row).not.toContainText("protein");
  // Nobody else's lunch changed.
  await page.goto(`/nutrition/${yesterday}?person=${ids.adult2}`);
  await expect(row).toContainText(
    `${Math.round(other.sum.protein)} g protein,`,
  );
});

test("the page follows the other phone", async ({ page, secondPhone }) => {
  await open(page, "adult1");
  await open(secondPhone, "adult1");
  await expect(
    secondPhone.getByText("21 meals, all as planned."),
  ).toBeVisible();
  await secondPhone.waitForTimeout(1500); // Realtime connects
  await record("adult1", yesterday, "breakfast", "skipped");
  for (const phone of [page, secondPhone])
    await expect(
      phone.getByText("21 meals: 20 as planned, 1 changed."),
    ).toBeVisible({ timeout: 10_000 });
});

test("a past day without a plan or a record stays empty", async ({ page }) => {
  const long = addDays(today, -200);
  await db
    .rpc("save_plan", {
      p_meals: [
        {
          id: randomUUID(),
          date: long,
          slot: "dinner",
          title: "Extra day",
          eaters: [{ eater_id: ids.adult1 }],
        },
      ],
    })
    .throwOnError();
  // A planned meal without a dish counts as a normal dinner: 36 g for this person's target, but there was no target yet.
  await open(page, "adult1", `&from=${addDays(long, -3)}`);
  await expect(
    page.getByRole("heading", { name: "Nothing known about these days" }),
  ).toBeVisible();
  await expect(shown(page)).not.toContainText("0 g");
  await page.goto(`/nutrition/${addDays(long, 1)}?person=${ids.adult1}`);
  await expect(
    page.getByRole("heading", { name: "Nothing known about this day" }),
  ).toBeVisible();
  await checkLook(page, { nutrition: true });
});

test("an address of a day that is not over leads to the page", async ({
  page,
}) => {
  for (const date of [today, "soon"]) {
    await page.goto(`/nutrition/${date}?person=${ids.adult2}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Nutrition",
    );
    await expect(page.getByRole("link", { name: "Adult 2" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

// ---- what the planner uses -------------------------------------------------------------------------------------------

const targetsOf = async (who: Who) =>
  (
    await db
      .from("eater_targets")
      .select(
        "effective_from, kcal_min, kcal_target, kcal_max, protein_g, review_on",
      )
      .eq("eater_id", ids[who])
      .order("effective_from")
      .throwOnError()
  ).data;

test("new targets apply from today on, and past days keep the old ones", async ({
  page,
}) => {
  await page.goto("/nutrition");
  await page.getByRole("link", { name: "What the planner uses" }).click();
  const save = page.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Adult 1: Calories").fill("2600");
  await page.getByLabel("Adult 1: Protein").fill("160");
  await page.getByLabel("Teen: Calories, at least").fill("2300");
  await page.getByLabel("Teen: Look again on").fill(addDays(today, 180));
  await checkLook(page, { nutrition: true });
  await save.click();
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByText(/^since /)).toHaveCount(3);
  await expect(save).toBeDisabled();
  await expect(page.getByLabel("Adult 1: Calories")).toHaveValue("2,600");

  expect(await targetsOf("adult1")).toEqual([
    {
      effective_from: addDays(today, -60),
      kcal_min: 2250,
      kcal_target: 2400,
      kcal_max: 2550,
      protein_g: 150,
      review_on: null,
    },
    {
      effective_from: today,
      kcal_min: 2450,
      kcal_target: 2600,
      kcal_max: 2750,
      protein_g: 160,
      review_on: null,
    },
  ]);
  expect((await targetsOf("teen")).at(-1)).toEqual({
    effective_from: today,
    kcal_min: 2300,
    kcal_target: 2300,
    kcal_max: null,
    protein_g: 55,
    review_on: addDays(today, 180),
  });
  expect(await targetsOf("adult2")).toHaveLength(1);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByText("Adult 1’s own goal is 160 g.")).toBeVisible();
});

/** What the coming days have for one person, from the plates in the database. */
const kcalOn = async (who: Who, date: string) => {
  const [sum] = perDay(await mealsOf(who, date, date), date, date);
  if (!sum) throw new Error(`Nothing planned on ${date}`);
  return sum.sum.kcal;
};
const tomorrow = addDays(today, 1);
/** 600 kcal more a day, but the soup and the stew of the sample are close to their largest portion: most of it is breakfast. */
const CLEARLY_MORE = 150;

test("meals that are already planned follow the new targets", async ({
  page,
}) => {
  const later = addDays(today, 2);
  const kcalOfBreakfast = async () =>
    (await mealsOf("adult1", later, later)).get(`${later} breakfast`)?.sum.kcal;
  // Confirmed ahead of time: this one is no longer a plan.
  await record("adult1", later, "breakfast", "as_planned");
  const before = {
    breakfast: await kcalOfBreakfast(),
    past: await kcalOn("adult1", yesterday),
    tomorrow: await kcalOn("adult1", tomorrow),
    later: await kcalOn("adult1", later),
    other: await kcalOn("adult2", tomorrow),
  };
  await page.goto("/targets");
  await page.getByLabel("Adult 1: Calories").fill("3000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  // "Saved" comes last: the plates are right by now. A day with both soup and stew can be full already, so the two days count together.
  const now = {
    tomorrow: await kcalOn("adult1", tomorrow),
    later: await kcalOn("adult1", later),
  };
  expect(now.tomorrow).toBeGreaterThanOrEqual(before.tomorrow);
  expect(now.later).toBeGreaterThanOrEqual(before.later);
  expect(now.tomorrow + now.later).toBeGreaterThan(
    before.tomorrow + before.later + CLEARLY_MORE,
  );
  expect(Math.max(now.tomorrow, now.later)).toBeLessThan(3150 * 1.02);
  expect(before.breakfast).toBeGreaterThan(0);
  expect(await kcalOfBreakfast()).toBe(before.breakfast);
  expect(await kcalOn("adult1", yesterday)).toBe(before.past);
  expect(await kcalOn("adult2", tomorrow)).toBe(before.other);
});

/** On the screen without scrolling, and nothing on top of it. */
const isInSight = (message: Locator) =>
  message.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [y + 1, y + height - 1].every((at) =>
      element.contains(document.elementFromPoint(x + width / 2, at)),
    );
  });

test("targets stay when the planned meals could not follow, and a second try does only the rest", async ({
  page,
}) => {
  const was = await kcalOn("adult1", tomorrow);
  let saves = 0;
  page.on("request", (request) => {
    if (
      request.url().endsWith("/rpc/set_targets") &&
      request.method() === "POST"
    )
      saves++;
  });
  await page.route("**/rpc/resize_meals", (route) =>
    route.fulfill({ status: 400, json: { code: "22023", message: "no" } }),
  );
  await page.goto("/targets");
  await page.getByLabel("Adult 1: Calories").fill("3000");
  await page.getByRole("button", { name: "Save" }).click();
  const problem = shown(page).getByRole("alert");
  await expect(problem).toContainText(
    "Saved, but the planned meals still have their old portions.",
  );
  expect(await isInSight(problem)).toBe(true);
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
  // The fields started afresh with the new number, and the message is still there.
  await expect(
    shown(page)
      .getByText(/^since /)
      .first(),
  ).toBeVisible();
  await expect(page.getByLabel("Adult 1: Calories")).toHaveValue("3,000");
  await expect(problem).toBeVisible();
  expect((await targetsOf("adult1")).at(-1)).toMatchObject({
    effective_from: today,
    kcal_target: 3000,
  });
  expect(await kcalOn("adult1", tomorrow)).toBe(was);
  await checkLook(page, { nutrition: true });

  // Again without luck, then with it.
  const refused = page.waitForResponse("**/rpc/resize_meals");
  await problem.getByRole("button", { name: "Try again" }).click();
  await refused;
  await expect(problem).toBeVisible();
  await page.unroute("**/rpc/resize_meals");
  await problem.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(problem).toHaveCount(0);
  expect(await kcalOn("adult1", tomorrow)).toBeGreaterThan(was + CLEARLY_MORE);
  expect(saves).toBe(1);
});

test("somebody who left the page at once hears of old portions, too", async ({
  page,
}) => {
  const was = await kcalOn("adult1", tomorrow);
  await page.route("**/rpc/resize_meals", async (route) => {
    await new Promise((done) => setTimeout(done, 2000));
    await route.fulfill({
      status: 400,
      json: { code: "22023", message: "no" },
    });
  });
  await page.goto("/nutrition");
  await page.getByRole("link", { name: "What the planner uses" }).click();
  await page.getByLabel("Adult 1: Calories").fill("3000");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nutrition");
  await expect(
    page.getByText(
      "Saved, but the planned meals still have their old portions.",
    ),
  ).toBeVisible();
  await checkLook(page, { nutrition: true });
  await page.unroute("**/rpc/resize_meals");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await kcalOn("adult1", tomorrow)).toBeGreaterThan(was + CLEARLY_MORE);
});

test("a later date, a number that makes no sense, and a failed save", async ({
  page,
}) => {
  await page.goto("/targets");
  const save = page.getByRole("button", { name: "Save" });
  const protein = page.getByLabel("Adult 2: Protein");
  await protein.fill("lots");
  await save.click();
  await expect(
    page.getByText("Adult 2, Protein: a number from 10 to 400."),
  ).toBeVisible();
  expect(await isInSight(shown(page).getByRole("alert"))).toBe(true);
  await checkLook(page, { nutrition: true });

  await protein.fill("120");
  const later = addDays(today, 5);
  await page.getByLabel("New numbers from").fill(later);
  await page.route("**/rpc/set_targets", (route) =>
    route.fulfill({ status: 400, json: { code: "22023", message: "no" } }),
  );
  await save.click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  await expect(protein).toHaveValue("120");
  expect(await targetsOf("adult2")).toHaveLength(1);

  await page.unroute("**/rpc/set_targets");
  await save.click();
  await expect(
    page.getByText(/^From \w+ \d+: 1,900 kcal, 120 g of protein$/),
  ).toBeVisible();
  // Until then the old number counts.
  await expect(protein).toHaveValue("115");
  await checkLook(page, { nutrition: true });
});

test("a person without targets starts with empty fields", async ({ page }) => {
  await db
    .from("eater_targets")
    .delete()
    .eq("eater_id", ids.teen)
    .throwOnError();
  await page.goto("/targets");
  await expect(page.getByLabel("Teen: Calories, at least")).toHaveValue("");
  await expect(page.getByLabel("Teen: Protein, at least")).toHaveValue("");
  await page.getByLabel("Teen: Calories, at least").fill("2100");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Teen, Protein/)).toBeVisible();
  await page.getByLabel("Teen: Protein, at least").fill("50");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  expect(await targetsOf("teen")).toMatchObject([
    { kcal_min: 2100, kcal_target: 2100, kcal_max: null, protein_g: 50 },
  ]);
});

// ---- the closed sections of a recipe and a food ----------------------------------------------------------------------

/** Opens "Nutrition" at the end of a page. Before that, nothing on the page is about it. */
async function openSection(page: Page) {
  const title = shown(page).locator("summary", { hasText: "Nutrition" });
  await expect(title).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await textOutsideNutrition(page)).not.toMatch(
    /protein|kcal|calories|carbs|label/i,
  );
  await title.click();
}
/** The number on the left of a row. */
const left = (page: Page, name: string) =>
  shown(page)
    .locator(".row", { has: page.getByText(name, { exact: true }) })
    .locator(".left");

test("a recipe says what one serving has", async ({ page }) => {
  const { data: recipes } = await db
    .from("recipes")
    .select("id, title")
    .throwOnError();
  // One where everything is known, and one with a few leaves of basil, which has no numbers.
  for (const sampleRecipe of [RECIPES.chickenRice, withBasil]) {
    const id = recipes.find(({ title }) => title === sampleRecipe.title)?.id;
    const list = sampleRecipe.components.flatMap(
      (part) => part.ingredients as [ProductKey, number, ...unknown[]][],
    );
    const sum = list
      .map(([key, grams]) => food(key, grams / sampleRecipe.servings))
      .reduce(plus, ZERO);
    const hasBasil = list.some(([key]) => key === "basil");
    await page.goto(`/recipes/${id}`);
    await openSection(page);
    await expect(
      page.getByText(
        `Per serving: the whole recipe divided by ${sampleRecipe.servings}`,
      ),
    ).toBeVisible();
    await expect(left(page, "Calories")).toHaveText(tens(sum.kcal));
    for (const [name, grams] of [
      ["Protein", sum.protein],
      ["Carbs", sum.carbs],
      ["Fat", sum.fat],
    ] as const)
      await expect(left(page, name)).toHaveText(`${Math.round(grams)} g`);
    await expect(
      page.getByText("No nutrition yet: Fresh basil", { exact: true }),
    ).toHaveCount(hasBasil ? 1 : 0);
    await checkLook(page, { nutrition: true });
  }
});

test("a recipe says at least from 15 g a serving without nutrition", async ({
  page,
}) => {
  const { data: foods } = await db
    .from("products")
    .select("id, name")
    .in("name", [PRODUCTS.egg.name, PRODUCTS.basil.name])
    .throwOnError();
  const idOf = (key: "egg" | "basil") =>
    foods.find(({ name }) => name === PRODUCTS[key].name)?.id;
  const extra = await extraFood();
  // For two: 100 g of eggs each, and basil and another food without nutrition, together just under and exactly 15 g each.
  for (const [basilG, plusSign] of [
    [19.9, ""],
    [20, "+"],
  ] as const) {
    const id = randomUUID();
    await db
      .rpc("save_recipe", {
        p: {
          id,
          title: "Extra recipe",
          servings: 2,
          slots: ["dinner"],
          steps: [],
          components: [
            {
              id: randomUUID(),
              name: "Eggs",
              role: "protein",
              ingredients: [
                { product_id: idOf("egg"), grams: 200, unit: "g" },
                { product_id: idOf("basil"), grams: basilG, unit: "g" },
                { product_id: extra, grams: 10, unit: "g" },
              ],
            },
          ],
        },
      })
      .throwOnError();
    await page.goto(`/recipes/${id}`);
    await openSection(page);
    await expect(left(page, "Protein")).toHaveText(`13${plusSign} g`);
    await expect(
      page.getByText(
        `${plusSign ? "+ At least. " : ""}No nutrition yet: ${PRODUCTS.basil.name}, Extra food`,
        { exact: true },
      ),
    ).toBeVisible();
    await checkLook(page, { nutrition: true });
  }
});

test("the numbers of a website stand beside ours, only to compare", async ({
  page,
}) => {
  const { data: egg } = await db
    .from("products")
    .select("id")
    .eq("name", PRODUCTS.egg.name)
    .single()
    .throwOnError();
  const id = randomUUID();
  const printed = (nutrient: string, amount: number, unit: string) => ({
    nutrient,
    amount,
    unit,
  });
  await db
    .rpc("save_recipe", {
      p: {
        id,
        title: "Extra recipe",
        servings: 2,
        slots: ["dinner"],
        steps: [],
        source_type: "link",
        source_url: "https://example.com/eggs",
        source_site: "example.com",
        stated_per_serving: [
          printed("energy", 540, "kcal"),
          printed("protein", 30, "g"),
        ],
        components: [
          {
            id: randomUUID(),
            name: "Eggs",
            role: "protein",
            ingredients: [{ product_id: egg.id, grams: 200, unit: "g" }],
          },
        ],
      },
    })
    .throwOnError();
  await page.goto(`/recipes/${id}`);
  await openSection(page);
  await expect(left(page, "Protein")).toHaveText("13 g"); // 100 g of eggs
  await expect(
    page.getByText("example.com says 540 kcal, 30 g protein"),
  ).toBeVisible();
  await checkLook(page, { nutrition: true });
});

// ---- what each of you gets, at the end of a dish -----------------------------------------------------------------------

const plates = (page: Page) =>
  shown(page).locator('section[aria-label="What each of you gets"]');
/** "Adult 1: 840 kcal, 70 g protein, 88 g carbs, 26 g fat" */
const platesText = (page: Page) =>
  plates(page)
    .locator(".row")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const text = (part: string) =>
          row.querySelector(part)?.textContent?.replace(/\s+/g, " ").trim();
        const name = row.querySelector(".what")?.firstChild?.textContent;
        return `${name}: ${text(".left")}, ${text(".under")}`;
      }),
    );
const saveExtraRecipe = async (
  foods: [ProductKey, number][],
  servings = 2,
): Promise<string> => {
  const { data: products } = await db
    .from("products")
    .select("id, name")
    .throwOnError();
  const id = randomUUID();
  await db
    .rpc("save_recipe", {
      p: {
        id,
        title: "Extra recipe",
        servings,
        slots: ["dinner"],
        steps: [],
        components: [
          {
            id: randomUUID(),
            name: "Pot",
            role: "mixed",
            ingredients: foods.map(([key, grams]) => ({
              product_id: products.find(
                ({ name }) => name === PRODUCTS[key].name,
              )?.id,
              grams,
              unit: "g",
            })),
          },
        ],
      },
    })
    .throwOnError();
  return id;
};

test("a plate is added up as the Nutrition page does it, for every meal of the plan", async () => {
  const from = addDays(today, -7);
  const to = addDays(today, 2);
  const { data: slots } = await db
    .rpc("day_slots", { p_from: from, p_to: to })
    .throwOnError();
  const { data: missing } = await db
    .rpc("missing_food", { p_from: from, p_to: to })
    .throwOnError();
  const seen = { past: 0, coming: 0, sides: 0, basil: 0 };
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = await loadDayOfPlates(db, date);
    // As if the database had said nothing: only the sums of the page of a dish.
    const planOnly = { meals: day.meals, known: [], missing: [] };
    for (const meal of day.meals)
      for (const who of WHO) {
        const row = slots.find(
          (one) =>
            one.date === date &&
            one.slot === meal.slot &&
            one.eater_id === ids[who],
        );
        const label = `${NAMES[who]}, ${date} ${meal.slot}`;
        const plate = plateOf(ids[who], meal, planOnly, day.foods);
        const shownPlate = plateOf(ids[who], meal, day, day.foods);
        if (row?.state === "away") {
          expect(plate, label).toBeNull();
          expect(shownPlate, label).toBeNull();
          continue;
        }
        if (!plate || !row) throw new Error(`No plate for ${label}`);
        expect(shownPlate, label).toMatchObject({
          atLeast: plate.atLeast,
          sides: plate.sides,
        });
        const isPast = date < today;
        for (const one of [plate, shownPlate]) {
          const near = (n: number | null | undefined, expected: number) =>
            expect(n, label).toBeCloseTo(expected, 4);
          near(one?.kcal, isPast ? row.kcal : row.planned_kcal);
          near(one?.proteinG, isPast ? row.protein_g : row.planned_protein_g);
          if (!isPast) continue;
          near(one?.carbsG, row.total_carbs_g);
          near(one?.fatG, row.fat_g);
        }
        if (isPast) {
          const grams = missing
            .filter((m) => m.date === date && m.eater_id === ids[who])
            .reduce((sum, m) => sum + m.grams, 0);
          expect(plate.atLeast, label).toBe(
            grams >= 15 && row.missing_count > 0,
          );
          const without = missingOn(meal, ids[who], day.foods);
          const inDatabase = missing.find(
            (m) =>
              m.date === date &&
              m.slot === meal.slot &&
              m.eater_id === ids[who],
          );
          expect(without.grams, label).toBeCloseTo(inDatabase?.grams ?? 0, 4);
          if (inDatabase) seen.basil++;
        }
        seen[isPast ? "past" : "coming"]++;
        seen.sides += plate.sides.length;
      }
  }
  for (const [what, count] of Object.entries(seen))
    expect(count, what).toBeGreaterThan(0);
});

test("the page of a planned dish says what is on each plate, and nothing of who is out", async ({
  page,
}) => {
  const { data: coming } = await db
    .from("planned_meals")
    .select("id, date, slot, recipe_id, planned_meal_eaters(eater_id, status)")
    .gt("date", today)
    .order("date")
    .throwOnError();
  const isOut = (meal: (typeof coming)[number], who: Who) =>
    meal.planned_meal_eaters.some(
      (one) => one.eater_id === ids[who] && one.status === "away",
    );
  const together = coming.find(
    (meal) => meal.slot === "dinner" && !WHO.some((who) => isOut(meal, who)),
  );
  const without = coming.find((meal) => isOut(meal, "teen"));
  for (const meal of [together, without]) {
    if (!meal) throw new Error("The sample has both kinds of meals");
    const at = `${meal.date} ${meal.slot}`;
    const expected: string[] = [];
    for (const who of WHO) {
      if (isOut(meal, who)) continue;
      const sum = (await mealsOf(who, meal.date, meal.date)).get(at)?.sum;
      if (!sum) throw new Error(`No meal of ${who}`);
      expected.push(
        `${NAMES[who]}: ${tens(sum.kcal)} kcal, ${Math.round(sum.protein)} g protein, ${Math.round(sum.carbs)} g carbs, ${Math.round(sum.fat)} g fat`,
      );
    }
    expect(expected).toHaveLength(meal === together ? 3 : 2);
    await page.goto(`/recipes/${meal.recipe_id}?meal=${meal.id}`);
    await expect(plates(page).locator("p").first()).toHaveText(
      `${longDay(meal.date).split(",")[0]} ${meal.slot}`,
    );
    // A side beside the dish is named after the numbers.
    expect(
      (await platesText(page)).map((line) => line.replace(/, with .*/, "")),
    ).toEqual(expected);
    await checkLook(page);
  }

  // From dish to dish by taps: Next keeps the page before in the document, hidden, with its own section.
  await page.goto("/recipes");
  for (const title of [RECIPES.chickenRice.title, RECIPES.stew.title]) {
    await shown(page).getByRole("link", { name: title }).click();
    await expect(plates(page)).toBeVisible();
    await checkLook(page);
    await page.goBack();
  }
});

test("a dish that is not planned says what the planner would put on the plates", async ({
  page,
}) => {
  // Little protein, so that the planner puts something beside it, bread with its fiber too.
  const id = await saveExtraRecipe([
    ["rice", 150],
    ["tomatoes", 300],
  ]);
  await page.goto(`/recipes/${id}`);
  const about = plates(page).locator("p").first();
  await expect(about).toHaveText("If planned for tonight");
  const before = await platesText(page);
  expect(before).toHaveLength(3);
  expect(before.join()).toContain("with ");
  await checkLook(page);

  // The plates are read again after the change. Until then nothing stands there, not the numbers of the dinner it replaces.
  let go = () => {};
  const held = new Promise<void>((done) => {
    go = done;
  });
  const reads = "**/rest/v1/rpc/missing_food*";
  await page.route(reads, async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Plan it" }).click();
  await page.getByRole("radio", { name: /^Tonight/ }).click();
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  let after: string[] = [];
  try {
    await expect(plates(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(plates(page)).toHaveCount(0);
    go();
    await expect(about).toHaveText("Dinner tonight");
    after = await platesText(page);
  } finally {
    go();
    await undo.click(); // whatever went wrong: the next tests need the old dinner
    await expect(about).toHaveText("If planned for tonight");
  }
  expect(after).toEqual(before);
});

test("food without nutrition makes a plate at least", async ({ page }) => {
  // 100 g of eggs and 20 g of basil a serving: too much without numbers to size a plate by, so everybody gets a serving.
  const id = await saveExtraRecipe([
    ["egg", 200],
    ["basil", 40],
  ]);
  const eggs = food("egg", 100);
  await page.goto(`/recipes/${id}`);
  await expect(plates(page)).toBeVisible();
  expect(await platesText(page)).toEqual(
    WHO.map(
      (who) =>
        `${NAMES[who]}: ${tens(eggs.kcal)}+ kcal, At least ${Math.round(eggs.protein)} g protein, ${Math.round(eggs.carbs)} g carbs, ${Math.round(eggs.fat)} g fat`,
    ),
  );
});

test("the plates keep their place while they are read, and are not there without a signal", async ({
  page,
}) => {
  const { data: coming } = await db
    .from("planned_meals")
    .select(
      "id, recipe_id, planned_meal_eaters(status, planned_boosters(grams))",
    )
    .gte("date", today)
    .throwOnError();
  // Every person has two lines: nobody is out, and nothing beside the dish needs a third.
  const meal = coming.find(({ planned_meal_eaters: people }) =>
    people.every(
      ({ status, planned_boosters: sides }) =>
        status === "eating" && sides.length === 0,
    ),
  );
  if (!meal) throw new Error("No such meal in the sample");
  const link = `/recipes/${meal.recipe_id}?meal=${meal.id}`;
  const below = shown(page).locator("summary", { hasText: "Nutrition" });
  const reads = "**/rest/v1/rpc/missing_food*";

  let go = () => {};
  const held = new Promise<void>((done) => {
    go = done;
  });
  await page.route(reads, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(link);
  await expect(below).toBeVisible();
  await page.waitForTimeout(500);
  await expect(plates(page)).toHaveCount(0);
  const place = await below.boundingBox();
  go();
  await expect(plates(page).locator(".row")).toHaveCount(3);
  expect(await below.boundingBox()).toEqual(place);

  await page.unroute(reads);
  await page.route(reads, (route) => route.abort());
  const refused = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/rpc/missing_food"),
  );
  await page.goto(link);
  await refused;
  await expect(shown(page).locator("section.invisible")).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(plates(page)).toHaveCount(0);
  await expect(below).toBeVisible();
});

/** A food that only these tests use. */
async function extraFood(more: { [key: string]: string | null | object } = {}) {
  const id = randomUUID();
  await db
    .rpc("save_product", {
      p: { id, name: "Extra food", nutrition_source: "missing", ...more },
    })
    .throwOnError();
  return id;
}

test("the numbers of a label can be typed in, also at the second try", async ({
  page,
}) => {
  const id = await extraFood();
  await page.goto(`/home/${id}`);
  await openSection(page);
  await expect(shown(page).getByText("No nutrition yet")).toBeVisible();
  await page.getByRole("button", { name: "Type in the numbers" }).click();
  const sheet = page.getByRole("dialog");
  const save = sheet.getByRole("button", { name: "Save" });
  await sheet.getByLabel("Serving").fill("50");
  await save.click();
  await expect(sheet.getByRole("alert")).toHaveText(
    "Calories: a number, 0 if none.",
  );
  await checkLook(page, { nutrition: true });
  await sheet.getByLabel("Calories").fill("190");
  await sheet.getByLabel(/^Fat/).fill("7");
  await sheet.getByLabel("Carbs, with fiber").fill("26");
  await sheet.getByLabel(/^Fiber/).fill("4");
  await sheet.getByLabel("Protein").fill("6");

  await page.route("**/rpc/set_product_nutrition", (route) =>
    route.fulfill({ status: 400, json: { code: "22023", message: "no" } }),
  );
  await save.click();
  await expect(sheet.getByRole("alert")).toHaveText("Not saved. Try again.");
  await expect(sheet.getByLabel("Calories")).toHaveValue("190");

  await page.unroute("**/rpc/set_product_nutrition");
  await save.click();
  await expect(sheet).toBeHidden();
  // Twice the serving of 50 g. Carbs as on the label, with the fiber.
  await expect(left(page, "Calories")).toHaveText("380");
  await expect(left(page, "Protein")).toHaveText("12 g");
  await expect(left(page, "Carbs")).toHaveText("52 g");
  await expect(left(page, "Fat")).toHaveText("14 g");
  await expect(page.getByText("Typed in", { exact: true })).toBeVisible();
  await checkLook(page, { nutrition: true });
  const { data } = await db
    .from("products")
    .select("carbs_g, fiber_g, nutrition_source")
    .eq("id", id)
    .single()
    .throwOnError();
  expect(data).toEqual({
    carbs_g: 44,
    fiber_g: 8,
    nutrition_source: "manual",
  });
});

test("numbers from Open Food Facts name it, with a link", async ({ page }) => {
  const id = await extraFood({
    nutrition_source: "database",
    nutrition_ref: "0000000000017",
    per_100g: { kcal: 100, protein_g: 10, carbs_g: 10, fat_g: 2 },
  });
  await page.goto(`/home/${id}`);
  await openSection(page);
  await expect(
    page.getByRole("link", { name: "Data from Open Food Facts" }),
  ).toHaveAttribute(
    "href",
    "https://world.openfoodfacts.org/product/0000000000017",
  );
  await expect(page.getByText("fiber not stated")).toBeVisible();
  await checkLook(page, { nutrition: true });
});

test("a label photo is sent for this food, and a failure says so", async ({
  page,
}) => {
  const id = await extraFood();
  const photo = await page.screenshot();
  // Nothing reaches the server that reads photos: reading one costs money.
  await page.route("**/storage/v1/object/**", (route) =>
    route.fulfill({ json: { Id: "x", Key: "x" } }),
  );
  const sent: unknown[] = [];
  let status = 500;
  await page.route("**/api/imports", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status, json: {} });
  });
  await page.goto(`/home/${id}`);
  await openSection(page);
  const choose = () =>
    shown(page)
      .locator('input[type="file"]')
      .last()
      .setInputFiles({ name: "a.png", mimeType: "image/png", buffer: photo });
  await choose();
  await expect(
    page.getByText("Nothing was sent. Check the connection and try again."),
  ).toBeVisible();
  await expect(page.getByText("Photo of the label")).toBeVisible();
  status = 201;
  await choose();
  await page.waitForURL(/\/imports\//);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({
    from: "photo",
    kind: "product",
    productId: id,
    photoIds: [expect.stringMatching(/^[0-9a-f-]{36}$/)],
  });
});

test("somebody without a planned day finds the plan and the planner's numbers", async ({
  page,
}) => {
  const { data: person } = await db
    .from("eaters")
    .insert({ name: "Extra person", target_mode: "range" })
    .select("id")
    .single()
    .throwOnError();
  await page.goto(`/nutrition?person=${person.id}`);
  await expect(
    page.getByRole("heading", { name: "No past days yet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Plan some days" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "What the planner uses" }),
  ).toBeInViewport();
  await checkLook(page, { nutrition: true });

  // From the first planned day on it is "more".
  await db
    .rpc("save_plan", {
      p_meals: [
        {
          id: randomUUID(),
          date: addDays(today, 30),
          slot: "dinner",
          title: "Extra day",
          eaters: [{ eater_id: person.id }],
        },
      ],
    })
    .throwOnError();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Plan more days" }),
  ).toBeVisible();
});
