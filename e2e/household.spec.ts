// Setup, the Household page and the quiet jobs when the app opens. Two households: "setup" starts with nobody named, "household" has people.
import { readFileSync } from "node:fs";
import {
  type Browser,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { addDays, todayIn } from "../src/lib/dates";
import { type Client, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { signedInTest } from "./test";

const APP = "http://127.0.0.1:3000";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const sheet = (page: Page) => page.getByRole("dialog");
/** What a phone does when somebody opens the app again. */
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
/** "Nothing was sent": what a write looks like without a signal. */
const noSignal = (page: Page, path: string) =>
  page.route(`**/rest/v1/${path}**`, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort(),
  );

base.describe("the first time", () => {
  let client: Client;

  /** The phone of one adult of the household "setup". */
  async function phone(browser: Browser, adult: 1 | 2) {
    const { cookies } = await signIn("setup", adult);
    const context = await browser.newContext({ baseURL: APP });
    await context.addCookies(
      cookies.map((cookie) => ({ ...cookie, url: APP })),
    );
    return context.newPage();
  }
  const people = async () =>
    (
      await client
        .from("eaters")
        .select("name, user_id, target_mode")
        .order("position")
        .throwOnError()
    ).data;
  async function name(page: Page, ...names: string[]) {
    for (const [i, text] of names.entries())
      await page.getByLabel(`Name ${i + 1}`, { exact: true }).fill(text);
    await button(page, "Next").click();
  }
  async function toTheEnd(page: Page) {
    await page.goto("/setup");
    await name(page, "Adult 1", "Adult 2", "Teen");
    await page.getByRole("radio", { name: "Adult 1" }).click();
    await button(page, "Next").click();
    await button(page, "Next").click();
    await expect(page.getByText("Dishes to start with")).toBeVisible();
  }
  const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" });

  base.beforeEach(async () => {
    ({ client } = await signIn("setup", 1));
    for (const table of [
      "planned_meals",
      "eaters",
      "recipes",
      "products",
    ] as const)
      await client.from(table).delete().not("id", "is", null).throwOnError();
  });

  base("names, who is usually out, and then the meals", async ({ browser }) => {
    base.slow();
    const page = await phone(browser, 1);
    await page.goto("/shopping"); // every page leads to the setup
    await expect(
      page.getByRole("heading", { name: "Who eats here?" }),
    ).toBeVisible();
    await expect(button(page, "Next")).toBeDisabled();
    await checkLook(page);

    // The return key goes from line to line, and there is always room for one more.
    await page.getByLabel("Name 1").pressSequentially("Adult 1");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Adult 1");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Teen");
    await expect(page.getByLabel("Name 4")).toBeVisible();
    await expect(
      page.getByText("Two people have the same name."),
    ).toBeVisible();
    await expect(button(page, "Next")).toBeDisabled();
    await page.getByLabel("Name 2").fill("Adult 2");
    await button(page, "Next").click();

    await expect(
      page.getByRole("heading", { name: "Which one are you?" }),
    ).toBeVisible();
    await checkLook(page);
    await page.getByRole("radio", { name: "Adult 1" }).click();

    await expect(
      page.getByRole("heading", { name: "Who is still growing?" }),
    ).toBeVisible();
    await expect(page.getByText("Such as a teenager.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Adult 1" })).toHaveCount(
      0,
    );
    await checkLook(page);
    await page.getByRole("checkbox", { name: "Teen" }).click();
    await button(page, "Next").click();

    await checkLook(page);
    for (const who of ["Adult 1", "Adult 2"])
      await expect(button(page, `${who} never`)).toBeVisible();
    await button(page, "Teen never").click();
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
      await page.getByRole("checkbox", { name: `${day} lunch` }).click();
    await expect(
      page.getByRole("radiogroup", { name: "How big is the meal?" }),
    ).toBeVisible();
    await page.getByRole("radio", { name: "Small" }).click();
    await checkLook(page);
    await button(page, "Done").click();
    await expect(page.getByText("Lunch, Mon to Fri")).toBeVisible();

    // Back keeps every answer.
    await button(page, "Back").click();
    await expect(page.getByRole("checkbox", { name: "Teen" })).toBeChecked();
    await button(page, "Next").click();
    await button(page, "Next").click();

    await expect(
      page.getByRole("checkbox", { name: /\d+ simple dishes/ }),
    ).toBeChecked();
    await checkLook(page);
    await page.getByRole("checkbox", { name: /simple dishes/ }).click();
    await button(page, "Done").click();
    await expect(tabs(page)).toBeVisible();

    expect(await people()).toEqual([
      { name: "Adult 1", user_id: expect.any(String), target_mode: "range" },
      { name: "Adult 2", user_id: null, target_mode: "range" },
      { name: "Teen", user_id: null, target_mode: "floor" },
    ]);
    const { data: targets } = await client
      .from("eater_targets")
      .select("kcal_min, kcal_target, kcal_max, protein_g")
      .throwOnError();
    expect(targets).toEqual([
      // The starting value; whoever is still growing gets none.
      { kcal_min: 1850, kcal_target: 2000, kcal_max: 2150, protein_g: 100 },
      { kcal_min: 1850, kcal_target: 2000, kcal_max: 2150, protein_g: 100 },
    ]);
    const { data: usual } = await client
      .from("usual_meals")
      .select("weekday, slot, is_away, size")
      .order("weekday")
      .throwOnError();
    expect(usual).toEqual(
      [1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        slot: "lunch",
        is_away: true,
        size: "small",
      })),
    );
    const { data: recipes } = await client
      .from("recipes")
      .select("id")
      .throwOnError();
    expect(recipes).toEqual([]);
    await page.goto("/setup"); // nothing left to ask
    await expect(tabs(page)).toBeVisible();
    await page.context().close();
  });

  base(
    "the starter dishes; without them no names either, so the setup can be tried again",
    async ({ browser }) => {
      base.slow();
      const page = await phone(browser, 1);
      await toTheEnd(page);
      await noSignal(page, "rpc/save_recipe");
      await button(page, "Done").click();
      await expect(page.getByText("Not saved. Try again.")).toBeVisible({
        timeout: 30_000,
      });
      expect(await people()).toEqual([]);
      await page.unroute("**/rest/v1/rpc/save_recipe**");
      await button(page, "Done").click();
      await expect(tabs(page)).toBeVisible({ timeout: 30_000 });
      expect(await people()).toHaveLength(3);
      const { data: recipes } = await client
        .from("recipes")
        .select("title")
        .throwOnError();
      expect(recipes.length).toBeGreaterThanOrEqual(20);
      expect(new Set(recipes.map((recipe) => recipe.title)).size).toBe(
        recipes.length,
      );
      await page.context().close();
    },
  );

  base("the second adult is asked once", async ({ browser }) => {
    base.slow();
    const first = await phone(browser, 1);
    await toTheEnd(first);
    await first.getByRole("checkbox", { name: /simple dishes/ }).click();
    await button(first, "Done").click();
    await expect(tabs(first)).toBeVisible();

    const second = await phone(browser, 2);
    await second.goto("/");
    await expect(
      second.getByRole("heading", { name: "Which one are you?" }),
    ).toBeVisible();
    const name = (who: string) => second.getByRole("radio", { name: who });
    await expect(name("Adult 1")).toHaveCount(0); // taken
    await expect(name("Adult 2")).not.toBeChecked();
    await checkLook(second);
    await noSignal(second, "rpc/link_me");
    await name("Adult 2").click();
    await expect(second.getByText("Not saved. Try again.")).toBeVisible();
    await expect(name("Adult 2")).not.toBeChecked();
    await second.unroute("**/rest/v1/rpc/link_me**");
    await name("Adult 2").click();
    await expect(tabs(second)).toBeVisible();
    await second.reload();
    await expect(tabs(second)).toBeVisible();
    expect((await people()).map((p) => p.user_id !== null)).toEqual([
      true,
      true,
      false,
    ]);
    await first.context().close();
    await second.context().close();
  });

  base("one person is asked about one person", async ({ browser }) => {
    base.slow();
    const first = await phone(browser, 1);
    await first.goto("/setup");
    await name(first, "Adult 1");
    // Not who this is, not who is growing, and no list with one name.
    await expect(
      first.getByRole("heading", { name: "When are you usually out?" }),
    ).toBeVisible();
    await first.getByRole("checkbox", { name: "Monday lunch" }).click();
    await first.getByRole("radio", { name: "Big" }).click();
    await checkLook(first);
    await button(first, "Next").click();
    await button(first, "Back").click();
    await expect(
      first.getByRole("checkbox", { name: "Monday lunch" }),
    ).toBeChecked();
    await button(first, "Next").click();
    await first.getByRole("checkbox", { name: /simple dishes/ }).click();
    await button(first, "Done").click();
    await expect(tabs(first)).toBeVisible();
    const { data: usual } = await client
      .from("usual_meals")
      .select("weekday, slot, size")
      .throwOnError();
    expect(usual).toEqual([{ weekday: 1, slot: "lunch", size: "big" }]);

    // The second adult comes later: there is no name to choose from, only one to type.
    const second = await phone(browser, 2);
    await second.goto("/");
    await expect(
      second.getByRole("heading", { name: "Who are you?" }),
    ).toBeVisible();
    await checkLook(second);
    await noSignal(second, "rpc/set_targets");
    const answer = async () => {
      await second.getByLabel("Your name").fill("Adult 2");
      await second.keyboard.press("Enter");
    };
    await answer();
    await expect(second.getByText("Not saved. Try again.")).toBeVisible();
    await second.unroute("**/rest/v1/rpc/set_targets**");
    await answer(); // the second try does not add a second person
    await expect(tabs(second)).toBeVisible();
    expect((await people()).map((p) => p.name)).toEqual(["Adult 1", "Adult 2"]);
    // Both have the starting value, however they came in.
    const { data: targets } = await client
      .from("eater_targets")
      .select("kcal_min, kcal_target, kcal_max, protein_g")
      .throwOnError();
    expect(targets).toEqual(
      Array(2).fill({
        kcal_min: 1850,
        kcal_target: 2000,
        kcal_max: 2150,
        protein_g: 100,
      }),
    );
    await first.context().close();
    await second.context().close();
  });

  base(
    "both set up at once: the first one counts, the second is asked who they are",
    async ({ browser }) => {
      base.slow();
      const first = await phone(browser, 1);
      const second = await phone(browser, 2);
      await toTheEnd(first);
      await toTheEnd(second);
      await first.getByRole("checkbox", { name: /simple dishes/ }).click();

      await noSignal(first, "rpc/setup_eaters");
      await button(first, "Done").click();
      await expect(first.getByText("Not saved. Try again.")).toBeVisible();
      expect(await people()).toEqual([]);
      await first.unroute("**/rest/v1/rpc/setup_eaters**");
      await button(first, "Done").click();
      await expect(tabs(first)).toBeVisible();

      await button(second, "Done").click();
      await expect(
        second.getByRole("heading", { name: "Which one are you?" }),
      ).toBeVisible();
      expect(await people()).toHaveLength(3);
      await first.context().close();
      await second.context().close();
    },
  );
});

const test = signedInTest("household");
const today = todayIn("America/Los_Angeles");
const SHOPS = ["Whole Foods", "Safeway", "Trader Joe's", "Costco"];
let client: Client;
let teen: string;
let adult: string;

test.describe("the Household page", () => {
  let errors: string[];
  test.afterEach(() => expect(errors).toEqual([]));
  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // A request that a test cuts off is not a mistake of the page.
      if (
        message.type() === "error" &&
        !message.text().startsWith("Failed to load resource")
      )
        errors.push(message.text());
    });
    // What earlier runs changed.
    ({ client } = await signIn("household", 1));
    const { data: eaters } = await client
      .from("eaters")
      .select("id, position")
      .order("position")
      .throwOnError();
    for (const [i, { id }] of eaters.entries())
      if (i > 2) await client.from("eaters").delete().eq("id", id);
      else
        await client
          .from("eaters")
          .update({ name: ["Adult 1", "Adult 2", "Teen"][i] ?? "" })
          .eq("id", id)
          .throwOnError();
    adult = eaters[0]?.id ?? "";
    teen = eaters[2]?.id ?? "";
    await client.rpc("set_usual_meals", { p_eater_id: teen, p: [] });
    const { data: stores } = await client
      .from("stores")
      .select()
      .throwOnError();
    for (const store of stores)
      if (!SHOPS.includes(store.name))
        await client.from("stores").delete().eq("id", store.id).throwOnError();
    for (const [i, name] of SHOPS.entries())
      await client
        .from("stores")
        .upsert({ name, position: i + 1 }, { onConflict: "household_id,name" })
        .throwOnError();
    await client
      .from("households")
      .update({ timezone: "America/Los_Angeles", recipe_units: "metric" })
      .not("id", "is", null)
      .throwOnError();
    await page.goto("/household");
    await expect(button(page, "Teen")).toBeVisible();
  });

  test("a new name shows at once, and on the other phone when it comes back", async ({
    page,
    secondPhone,
  }) => {
    await secondPhone.goto("/household");
    await expect(button(secondPhone, "Adult 2")).toBeVisible();
    await button(page, "Adult 2").click();
    await checkLook(page);
    await page.getByLabel("Name", { exact: true }).fill("Adult Two");
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByRole("heading")).toHaveText("Adult Two");
    await button(page, "Done").click();
    await expect(button(page, "Adult Two")).toBeVisible();
    await comeBack(secondPhone);
    await expect(button(secondPhone, "Adult Two")).toBeVisible();
    await page.reload();
    await expect(button(page, "Adult Two")).toBeVisible();
  });

  test("a name that could not be saved goes back", async ({ page }) => {
    await noSignal(page, "eaters");
    await button(page, "Adult 2").click();
    await page.getByLabel("Name", { exact: true }).fill("Nobody");
    await page.keyboard.press("Enter");
    await button(page, "Done").click();
    await expect(page.getByText("Not saved. Try again.")).toBeVisible({
      timeout: 20_000, // it tries four times first
    });
    await expect(button(page, "Adult 2")).toBeVisible();
    await expect(button(page, "Nobody")).toHaveCount(0);
  });

  test("somebody new, with Undo", async ({ page }) => {
    await page.getByLabel("Add a name").fill("Guest");
    await page.keyboard.press("Enter");
    await expect(button(page, "Guest")).toBeVisible();
    await button(page, "Undo").click();
    await expect(button(page, "Guest")).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await client.from("eaters").select("id").throwOnError()).data.length,
      )
      .toBe(3);
  });

  test("lunch at school, every weekday", async ({ page }) => {
    const usual = async () =>
      (
        await client
          .from("usual_meals")
          .select("weekday, size, is_away")
          .eq("eater_id", teen)
          .eq("is_away", true)
          .order("weekday")
          .throwOnError()
      ).data;
    await button(page, "Teen").click();
    await button(page, "Usually out never").click();
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
      await page.getByRole("checkbox", { name: `${day} lunch` }).click();
    await page.getByRole("radio", { name: "Big" }).click();
    await checkLook(page);
    await button(page, "Done").click();
    await expect(page.getByText("Lunch, Mon to Fri")).toBeVisible();
    await expect.poll(usual).toEqual(
      [1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        size: "big",
        is_away: true,
      })),
    );
    await page.reload();
    await expect(page.getByText("Lunch, Mon to Fri")).toBeVisible();

    await noSignal(page, "rpc/set_usual_meals");
    await button(page, "Teen Lunch, Mon to Fri").click();
    await button(page, "Usually out Lunch, Mon to Fri").click();
    await page.getByRole("checkbox", { name: "Friday lunch" }).click();
    await button(page, "Done").click();
    await expect(page.getByText("Not saved. Try again.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText("Lunch, Mon to Fri")).toBeVisible();
  });

  test("shops: add, rename, put in order", async ({ page }) => {
    const order = async () =>
      (
        await client
          .from("stores")
          .select("name")
          .order("position")
          .throwOnError()
      ).data.map((store) => store.name);
    await checkLook(page);
    await page.getByLabel("Add a shop").fill("Market");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Market added")).toBeVisible();
    await expect.poll(order).toEqual([...SHOPS, "Market"]);

    await button(page, "Market").click();
    await expect(button(page, "Move down")).toHaveCount(0); // it is the last one
    await checkLook(page);
    await button(page, "Move up").click();
    await button(page, "Move up").click();
    await expect
      .poll(order)
      .toEqual(["Whole Foods", "Safeway", "Market", "Trader Joe's", "Costco"]);
    await page.getByLabel("Name", { exact: true }).fill("Farm shop");
    await button(page, "Done").click();
    await expect(button(page, "Farm shop")).toBeVisible();
    await expect.poll(order).toContain("Farm shop");
  });

  test("another time zone", async ({ page }) => {
    await button(page, "Time zone Pacific Time").click();
    await expect(
      page.getByRole("radio", { name: "Pacific Time" }),
    ).toBeChecked();
    await checkLook(page);
    await page.getByRole("radio", { name: "Eastern Time" }).click();
    await button(page, "Done").click();
    await expect(button(page, "Time zone Eastern Time")).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await client
              .from("households")
              .select("timezone")
              .single()
              .throwOnError()
          ).data.timezone,
      )
      .toBe("America/New_York");
  });

  test("recipes in pounds and ounces: at once, on the other phone when it comes back, and back to grams", async ({
    page,
    secondPhone,
  }) => {
    const { data: line } = await client
      .from("recipe_ingredients")
      .select("recipe_components!inner(recipe_id, recipes!inner(archived_at))")
      .eq("unit", "g")
      .gte("quantity", 300)
      .is("recipe_components.recipes.archived_at", null)
      .limit(1)
      .single()
      .throwOnError();
    const recipe = `/recipes/${line.recipe_components.recipe_id}`;
    const amounts = async (on: Page, unit: RegExp, not: RegExp) => {
      const rows = on
        .getByRole("region", { name: "Ingredients" })
        .locator(".row .left");
      await expect(rows.filter({ hasText: unit }).first()).toBeVisible();
      await expect(rows.filter({ hasText: not })).toHaveCount(0);
      await expect(on.getByRole("region", { name: "Steps" })).toBeVisible();
    };
    const [grams, ounces] = [/\d g$/, /\d (oz|lb)$/];
    await secondPhone.goto(recipe);
    await amounts(secondPhone, grams, ounces);
    const units = async () =>
      (
        await client
          .from("households")
          .select("recipe_units")
          .single()
          .throwOnError()
      ).data.recipe_units;
    await button(page, "Recipes in Grams").click();
    await expect(page.getByRole("radio", { name: "Grams" })).toBeChecked();
    await checkLook(page);
    await page.getByRole("radio", { name: "Pounds and ounces" }).click();
    await button(page, "Done").click();
    await expect(button(page, "Recipes in Pounds and ounces")).toBeVisible();
    await expect.poll(units).toBe("us");
    // Only taps from here on: nothing loads the app again.
    await page.evaluate(() => document.body.setAttribute("data-same", ""));
    await page.getByRole("link", { name: "Back" }).click();
    await page.getByRole("link", { name: "Recipes", exact: true }).click();
    await page.locator(`a[href^="${recipe}"]:visible`).first().click();
    await amounts(page, ounces, grams);
    await expect(page.locator("body")).toHaveAttribute("data-same", "");
    await comeBack(secondPhone);
    await amounts(secondPhone, ounces, grams);
    await secondPhone.goto("/household");
    await button(secondPhone, "Recipes in Pounds and ounces").click();
    await secondPhone.getByRole("radio", { name: "Grams" }).click();
    await expect.poll(units).toBe("metric");
    await comeBack(page);
    await amounts(page, grams, ounces);
  });

  test("one person's food history: a copy, then gone; the others keep theirs", async ({
    page,
  }) => {
    const yesterday = addDays(today, -1);
    const eaten = async () =>
      (
        await client
          .from("intake_meals")
          .select("eater_id, date")
          .in("date", [yesterday, today])
          .eq("slot", "breakfast")
          .throwOnError()
      ).data.map(
        (meal) => `${meal.eater_id === teen ? "Teen" : "Adult"} ${meal.date}`,
      );
    for (const date of [yesterday, today]) {
      await client
        .from("planned_meals")
        .delete()
        .eq("date", date)
        .eq("slot", "breakfast")
        .throwOnError();
      const { data } = await client
        .rpc("record_intake", {
          p_meal_id: null as unknown as string,
          p_expected: null,
          p_entries: [adult, teen].map((eater_id) => ({
            eater_id,
            status: "elsewhere",
            title: "Pancakes",
            items: [],
          })),
          p_date: date,
          p_slot: "breakfast",
        })
        .throwOnError();
      expect(data).toBe("recorded");
    }
    expect(await eaten()).toHaveLength(4);

    await button(page, "Teen").click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      button(page, "Save a copy of the food history").click(),
    ]);
    expect(file.suggestedFilename()).toBe(`Food history Teen ${today}.json`);
    const copy = JSON.parse(readFileSync(await file.path(), "utf8"));
    expect(copy.person.name).toBe("Teen");
    expect(JSON.stringify(copy.eaten)).toContain("Pancakes");
    expect(JSON.stringify(copy)).not.toContain(adult);

    await button(page, "Delete the food history").click();
    await checkLook(page);
    await button(page, "Cancel").click();
    expect(await eaten()).toHaveLength(4);
    await button(page, "Teen").click();
    await button(page, "Delete the food history").click();
    await button(page, "Delete").click();
    await expect(
      page.getByText("Teen’s food history is deleted"),
    ).toBeVisible();
    expect((await eaten()).sort()).toEqual(
      [`Adult ${yesterday}`, `Adult ${today}`, `Teen ${today}`].sort(),
    );
  });

  test("sign out", async ({ page }) => {
    await button(page, "Sign out").click();
    await expect(button(page, "Sign in with Google")).toBeVisible();
    await page.goto("/household");
    await expect(button(page, "Sign in with Google")).toBeVisible();
  });
});

test.describe("when the app opens", () => {
  const JPEG = new Uint8Array([255, 216, 255]);
  const ago = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  const files = async (bucket: "imports" | "recipe-photos", id: string) =>
    ((await client.storage.from(bucket).list(id)).data ?? []).map(
      (file) => file.name,
    );
  async function photo(bucket: "imports" | "recipe-photos") {
    const id = crypto.randomUUID();
    for (const size of ["full", "thumb"])
      expect(
        (
          await client.storage
            .from(bucket)
            .upload(`${id}/${size}.jpg`, JPEG, { contentType: "image/jpeg" })
        ).error,
      ).toBeNull();
    return id;
  }
  /** A saved recipe import whose review ended some days ago. Its photos are due after 30. */
  async function savedImport(days: number) {
    const id = await photo("imports");
    await client
      .from("imports")
      .insert({
        kind: "recipe",
        status: "saved",
        draft: {},
        photo_ids: [id],
        created_at: ago(days),
        updated_at: ago(days),
      })
      .throwOnError();
    return id;
  }
  const checkedOn = async () =>
    (
      await client
        .from("households")
        .select("photos_checked_on")
        .single()
        .throwOnError()
    ).data.photos_checked_on;
  const setCheckedOn = (date: string | null) =>
    client
      .from("households")
      .update({ photos_checked_on: date })
      .not("id", "is", null)
      .throwOnError();

  test("photos that are due really go, once a day; the others and kept photos stay", async ({
    page,
  }) => {
    ({ client } = await signIn("household", 1));
    await client.from("imports").delete().not("id", "is", null).throwOnError();
    const due = await savedImport(31);
    const young = await savedImport(29);
    const kept = await photo("recipe-photos");
    await setCheckedOn(addDays(today, -1));

    await page.goto("/household");
    await expect.poll(() => files("imports", due)).toEqual([]);
    expect(await checkedOn()).toBe(today);
    expect(await files("imports", young)).toEqual(["full.jpg", "thumb.jpg"]);
    expect(await files("recipe-photos", kept)).toEqual([
      "full.jpg",
      "thumb.jpg",
    ]);
    await expect
      .poll(
        async () =>
          (
            await client
              .from("imports")
              .select("photos_deleted_at")
              .contains("photo_ids", [due])
              .single()
              .throwOnError()
          ).data.photos_deleted_at,
      )
      .not.toBeNull();

    // The second time on the same day nothing is asked, so a photo that became due stays until tomorrow.
    const later = await savedImport(31);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const claimed = page.waitForResponse("**/rpc/claim_photo_cleanup");
    await page.reload();
    expect(await (await claimed).json()).toBe(false);
    await comeBack(page);
    await page.waitForTimeout(1000);
    expect(asked.filter((url) => url.includes("photos_to_delete"))).toEqual([]);
    expect(await files("imports", later)).toHaveLength(2);

    await setCheckedOn(addDays(today, -1)); // the next day
    await comeBack(page);
    await expect.poll(() => files("imports", later)).toEqual([]);

    await client.storage
      .from("imports")
      .remove([`${young}/full.jpg`, `${young}/thumb.jpg`]);
    await client.storage
      .from("recipe-photos")
      .remove([`${kept}/full.jpg`, `${kept}/thumb.jpg`]);
  });

  test("past meals leave the stock without a question", async ({ page }) => {
    ({ client } = await signIn("household", 1));
    const { data: past } = await client
      .from("planned_meals")
      .select("id")
      .lt("date", today)
      .neq("status", "cancelled")
      .limit(1)
      .throwOnError();
    const id = past[0]?.id ?? "";
    await client
      .from("planned_meals")
      .update({ is_settled: false })
      .eq("id", id)
      .throwOnError();
    await page.goto("/household");
    await expect
      .poll(
        async () =>
          (
            await client
              .from("planned_meals")
              .select("is_settled")
              .eq("id", id)
              .single()
              .throwOnError()
          ).data.is_settled,
      )
      .toBe(true);
    await expect(page.getByText(/did you eat/i)).toHaveCount(0);
  });
});
