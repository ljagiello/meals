import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { z } from "zod";
import { productJson } from "../src/domain/rpc";
import { ImportDraft } from "../src/features/imports/ai/read-photos";
import { newFood } from "../src/features/imports/food-facts";
import { reviewPage } from "../src/features/imports/recipe-review";
import { SAMPLE_ANSWERS } from "../src/features/imports/samples";
import { StoredDraft } from "../src/features/imports/stored-draft";
import { type Client, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

// All AI answers here are the fixed samples of src/features/imports/samples.ts. No model is asked, and no site is opened: every
// address ends in the reserved recipe.test. The saved foods and dishes come from another file and change: none is named here.

/** Collects what the browser complains about. A test that causes a failure on purpose takes that one out with causedHere(). */
function watch(context: BrowserContext, problems: string[]) {
  context.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  context.on("weberror", (error) => {
    problems.push(error.error().message);
  });
}
const strict = (base: ReturnType<typeof signedInTest>) =>
  base.extend<{ problems: string[] }>({
    problems: [
      async ({ context }, use) => {
        const problems: string[] = [];
        watch(context, problems);
        await use(problems);
        expect(problems, "Errors in the browser console").toEqual([]);
      },
      { auto: true },
    ],
  });
/** Exactly one request was refused by the test itself. */
function causedHere(problems: string[]) {
  const at = problems.findIndex((text) =>
    text.startsWith("Failed to load resource"),
  );
  expect(at).toBeGreaterThanOrEqual(0);
  problems.splice(at, 1);
}

const test = strict(signedInTest("imports"));
const emptyTest = strict(signedInTest("empty", { food: false }));

let db: Client;
test.beforeAll(async () => {
  db = (await signIn("imports")).client;
});
/** Every test starts without what an earlier one brought in. Everything that an import saved knows its import. */
test.beforeEach(async () => {
  await db.from("recipes").delete().not("import_id", "is", null).throwOnError();
  await db
    .from("products")
    .delete()
    .or('import_id.not.is.null,name.eq."Test yogurt"')
    .throwOnError();
  await db.from("product_aliases").delete().neq("alias", "none").throwOnError();
  await db.from("imports").delete().neq("id", randomUUID()).throwOnError();
});

/** A food with this name, saved for this test if the household has none. */
async function foodNamed(name: string) {
  const { data: there } = await db
    .from("products")
    .select("id")
    .eq("name", name)
    .maybeSingle()
    .throwOnError();
  if (there) return there.id;
  const [id, from] = [randomUUID(), randomUUID()];
  await db
    .from("imports")
    .insert({
      id: from,
      kind: "product",
      source_type: "text",
      source_text: name,
      status: "discarded",
    })
    .throwOnError();
  await db
    .rpc("save_product", {
      p: productJson({ ...newFood({ id, name }), importId: from }),
    })
    .throwOnError();
  return id;
}

/** A photo with stripes, drawn here so that no picture has to live in the repo. */
async function picture(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    for (let y = 0; y < 800; y += 40) {
      context.fillStyle = y % 80 === 0 ? "silver" : "gray";
      context.fillRect(0, y, 600, 40);
    }
    return canvas.toDataURL("image/jpeg", 0.8).split(",")[1] ?? "";
  });
  return {
    name: "photo.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(data, "base64"),
  };
}

/** IMPORT_SHOTS=<folder> keeps a picture of every screen, to look at beside the layout. */
const SHOTS = process.env.IMPORT_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(350); // sheets slide in
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** Both sizes a phone can have here. */
async function look(page: Page, name: string, options = {}) {
  const usual = page.viewportSize();
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 640 },
  ]) {
    await page.setViewportSize(size);
    await checkLook(page, options);
    await shot(page, `${name}-${size.width}`);
  }
  if (usual) await page.setViewportSize(usual);
}

const FIELD = "Paste a link or search";
const LINK = "https://recipe.test/chicken-fajitas";
/** What the sample page and the sample photo hold. */
const TITLE = "Chicken fajitas";
const NEW_FOOD = "Fajita seasoning";
const FROM_PHOTO = "Sample, not read from your photo.";
/** Next keeps pages that were left alive and hidden, so only what is shown counts. */
const review = (page: Page) => page.getByRole("heading", { level: 1 });
/** The title looks the same before Save, the address does not. */
const saved = (page: Page) =>
  expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
const titleField = (page: Page) => page.getByRole("textbox", { name: "Title" });
const edit = (page: Page) =>
  page.getByRole("button", { name: "Edit", exact: true }).click();
const importIdOf = (page: Page) => page.url().split("/").at(-1) ?? "";
const statusOf = async (id: string) => {
  const { data } = await db
    .from("imports")
    .select("status")
    .eq("id", id)
    .maybeSingle()
    .throwOnError();
  return data?.status;
};
/** Only what an import saved. */
const fajitas = async () => {
  const { data } = await db
    .from("recipes")
    .select("id, source_url, servings")
    .eq("title", TITLE)
    .not("import_id", "is", null)
    .throwOnError();
  return data;
};
const savedLines = async () => {
  const [recipe] = await fajitas();
  const { data } = await db
    .from("recipe_ingredients")
    .select(
      "quantity, unit, grams, products (name, nutrition_source), recipe_components!inner (recipe_id)",
    )
    .eq("recipe_components.recipe_id", recipe?.id ?? "")
    .throwOnError();
  return data;
};

/** Starts an import the way every screen does, and opens it. */
async function open(page: Page, body: Record<string, unknown>) {
  const id = randomUUID();
  const response = await page.request.post("/api/imports", {
    data: { id, ...body },
  });
  expect(response.status()).toBe(202);
  await page.goto(`/imports/${id}`);
  return id;
}
async function uploaded(page: Page) {
  const id = randomUUID();
  const { buffer, mimeType } = await picture(page);
  for (const size of ["full", "thumb"]) {
    const { error } = await db.storage
      .from("imports")
      .upload(`${id}/${size}.jpg`, buffer, { contentType: mimeType });
    if (error) throw error;
  }
  return id;
}

const openLabel = async (page: Page) =>
  open(page, {
    from: "photo",
    kind: "product",
    photoIds: [await uploaded(page)],
    productId: null,
  });

test("a link becomes a recipe with one question; the same link again opens it", async ({
  page,
}) => {
  await page.goto("/recipes/new");
  await look(page, "new-empty");
  await page.getByPlaceholder(FIELD).fill(LINK);
  await page.getByPlaceholder(FIELD).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Reading the page" }),
  ).toBeVisible();
  await look(page, "reading");
  await expect(review(page)).toHaveText(TITLE);
  await expect(page.getByText("From a link, not saved yet")).toBeVisible();
  await expect(page.getByText("Sample, not from the web.")).toBeVisible();
  await look(page, "recipe-review");
  // A finished recipe, not a form: nothing to tap but these.
  await expect(page.getByRole("main").getByRole("button")).toHaveText([
    "Cancel",
    "Edit",
    /How many\?$/,
    "Save",
  ]);
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  await expect(page.getByText("30 minutes, for 4")).toBeVisible();

  // The editor has everything filled in, and what is changed there shows here.
  await edit(page);
  await expect(titleField(page)).toHaveValue(TITLE);
  await expect(page.getByRole("button", { name: /How many/ })).toBeVisible();
  await look(page, "recipe-review-edit");
  await titleField(page).fill("");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Add a title" }).click();
  await titleField(page).fill(TITLE);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(review(page)).toHaveText(TITLE);

  await page.getByRole("button", { name: /How many/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await look(page, "recipe-question");
  // One tap answers and closes.
  await page.getByRole("radio", { name: "3", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("How many?")).toBeHidden();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page);
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
  expect(await fajitas()).toMatchObject([{ source_url: LINK, servings: 4 }]);
  const lines = await savedLines();
  // Three peppers are the answer.
  expect(lines.map((line) => `${line.quantity} ${line.unit}`).sort()).toEqual([
    "1 piece",
    "1 tbsp",
    "1.5 lb",
    "2 tbsp",
    "3 piece",
    "8 piece",
  ]);
  expect(lines.find((line) => line.unit === "lb")?.grams).toBe(680.4);
  for (const { grams, products } of lines) {
    expect(grams, products.name).toBeGreaterThan(0);
    // An everyday food brings its numbers. Only the mix waits for a label.
    expect(products.nutrition_source === "missing", products.name).toBe(
      products.name === NEW_FOOD,
    );
  }

  await page.goto("/recipes");
  await page.getByPlaceholder(FIELD).fill(LINK);
  await page.getByPlaceholder(FIELD).press("Enter");
  await expect(page.getByText("You have this recipe.")).toBeVisible();
  await look(page, "have-it");
  await page.getByRole("link", { name: TITLE }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  expect(await fajitas()).toHaveLength(1);
});

test("a food with another name here: the answer is used and remembered", async ({
  page,
}) => {
  const id = await foodNamed("Seasoning");
  await open(page, { from: "link", url: LINK });
  await page
    .getByRole("button", { name: new RegExp(`${NEW_FOOD}.*Which one`) })
    .click();
  await look(page, "recipe-which");
  await page.getByRole("button", { name: /^Seasoning\s*Use$/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page);
  const names = (await savedLines()).map((line) => line.products.name);
  expect(names).toContain("Seasoning");
  expect(names).not.toContain(NEW_FOOD);
  const { data } = await db
    .from("product_aliases")
    .select("alias, product_id")
    .throwOnError();
  expect(data).toEqual([{ alias: NEW_FOOD.toLowerCase(), product_id: id }]);

  // Next time nobody is asked.
  await db.from("recipes").delete().not("import_id", "is", null).throwOnError();
  await open(page, { from: "link", url: LINK });
  await expect(page.getByText("Seasoning", { exact: true })).toBeVisible();
  await expect(page.getByText("Which one?")).toBeHidden();
});

test("what is typed without return is not lost: Done, Save, another food", async ({
  page,
}) => {
  const [added, other] = ["Flumpkin", "Flumpkin seasoning"];
  await open(page, { from: "link", url: LINK });
  await page.getByRole("button", { name: /How many/ }).click();
  await page.getByLabel("Another food").fill(other);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Done", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const list = page.getByRole("region", { name: "Ingredients" });
  await expect(list.getByText(other, { exact: true })).toBeVisible();

  await edit(page);
  await page.getByLabel("Add an ingredient").first().fill(`200 g ${added}`);
  await page.getByLabel("Add a step").fill("Stir in the flumpkin.");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(list.getByText(added, { exact: true })).toBeVisible();
  await expect(page.getByText("Stir in the flumpkin.")).toBeVisible();

  // An amount without a food waits in its field.
  await edit(page);
  await page.getByLabel("Add an ingredient").first().fill("300 g");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Which food?" }).click();
  const field = page.getByLabel("Add an ingredient").first();
  await expect(field).toHaveValue("300 g");
  await look(page, "recipe-typed");

  // Straight from the editor.
  await field.fill("1 tsp flumpkin salt");
  await page.getByLabel("Add a step").fill("Serve it.");
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page);
  const names = (await savedLines()).map((line) => line.products.name);
  expect(names).toEqual(
    expect.arrayContaining([added, other, "Flumpkin salt"]),
  );
  await expect(page.getByText("Stir in the flumpkin.")).toBeVisible();
  await expect(page.getByText("Serve it.")).toBeVisible();
});

test("the same request twice is one import", async ({ page }) => {
  const id = randomUUID();
  const send = () =>
    page.request.post("/api/imports", {
      data: { id, from: "link", url: LINK },
    });
  const answers = await Promise.all([send(), send()]);
  expect(answers.map((answer) => answer.status())).toEqual([202, 202]);
  const { data } = await db.from("imports").select("id").throwOnError();
  expect(data).toEqual([{ id }]);
  await page.goto(`/imports/${id}`);
  await expect(review(page)).toHaveText(TITLE);
});

test("two recipes in one photo: one after the other, saved together", async ({
  page,
}) => {
  const id = await open(page, { from: "link", url: LINK });
  await expect(review(page)).toHaveText(TITLE);
  const { data } = await db
    .from("imports")
    .select("draft")
    .eq("id", id)
    .single()
    .throwOnError();
  const draft = StoredDraft.parse(data.draft);
  if (draft.type !== "recipe" || !draft.recipes[0]) throw new Error("no draft");
  const [first] = draft.recipes;
  const copy = (title: string) => ({
    ...first,
    id: randomUUID(),
    title,
    parts: first.parts.map((part) => ({ ...part, id: randomUUID() })),
  });
  const insert = async () => {
    const both = randomUUID();
    await db
      .from("imports")
      .insert({
        id: both,
        kind: "recipe",
        status: "ready",
        photo_ids: [randomUUID()],
        draft: {
          type: "recipe",
          recipes: [copy(TITLE), copy("My soup")],
        },
      })
      .throwOnError();
    await page.goto(`/imports/${both}`);
    await expect(page.getByText("1 of 2")).toBeVisible();
    // This draft did not come from the samples, so nothing says so.
    await expect(page.getByText(/^Samples?,/)).toBeHidden();
  };
  const titles = async () =>
    (
      await db
        .from("recipes")
        .select("title")
        .not("import_id", "is", null)
        .order("title")
        .throwOnError()
    ).data.map((row) => row.title);

  await insert();
  await page.getByRole("button", { name: "Leave this one out" }).click();
  await expect(review(page)).toHaveText("My soup");
  // Nothing would be left to save.
  await expect(
    page.getByRole("button", { name: "Leave this one out" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Save" }).click();
  await saved(page);
  expect(await titles()).toEqual(["My soup"]);
  await db.from("recipes").delete().not("import_id", "is", null).throwOnError();

  await insert();
  await look(page, "two-first");
  await page.getByRole("button", { name: "Next recipe" }).click();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expect(review(page)).toHaveText("My soup");
  expect(await titles()).toEqual([]);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  expect(await titles()).toEqual([TITLE, "My soup"]);
});

test("words: saved recipes, the web, AI, or typed in", async ({ page }) => {
  await page.goto("/recipes/new?q=fajitas");
  await look(page, "words");
  await page.getByRole("button", { name: /Search the web/ }).click();
  const hit = page.getByRole("button", { name: /recipe\.test/ }).first();
  await expect(hit).toBeVisible();
  await expect(page.getByText("Samples, not from the web.")).toBeVisible();
  await look(page, "hits");
  await hit.click();
  await expect(page.getByText("From the web, not saved yet")).toBeVisible();

  await page.goBack();
  await page.getByRole("button", { name: /Write one with AI/ }).click();
  await page.getByRole("checkbox", { name: "High protein" }).click();
  await look(page, "wish");
  await page.getByRole("button", { name: "Write a recipe" }).click();
  await expect(page.getByText("Written by AI, not saved yet")).toBeVisible();
  await expect(page.getByText("Sample, not written for you.")).toBeVisible();
  await look(page, "ai-review");
  // Closed, so that nobody has to read it.
  await expect(page.getByText("Protein per serving")).toBeHidden();
  await page.locator("main").getByText("Nutrition", { exact: true }).click();
  await look(page, "ai-nutrition", { nutrition: true });

  // The sheet of the page that was left does not stand open.
  await page.goBack();
  await expect(page.getByRole("button", { name: /Write one/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: /Type it in/ }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}\/edit\?title=fajitas/);
  await expect(titleField(page)).toHaveValue("fajitas");
});

test("a photo of a recipe; Cancel asks once and deletes the photo", async ({
  page,
}) => {
  await page.goto("/recipes/new");
  await page.locator("input[type=file]").setInputFiles(await picture(page));
  await expect(page).toHaveURL(/\/imports\//);
  await expect(page.getByText("From your photo, not saved yet")).toBeVisible();
  await expect(page.getByText(FROM_PHOTO)).toBeVisible();
  await look(page, "recipe-photo");
  const id = importIdOf(page);
  const { data } = await db
    .from("imports")
    .select("photo_ids")
    .eq("id", id)
    .single()
    .throwOnError();
  const [photo] = data.photo_ids;
  const stored = async () =>
    (await db.storage.from("imports").list(photo)).data?.length;
  expect(await stored()).toBe(2);

  await page.getByRole("button", { name: "Cancel" }).click();
  await look(page, "throw-away");
  await page.getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Throw away" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  expect(await statusOf(id)).toBe("discarded");
  await expect.poll(stored).toBe(0);
  await page.goto(`/imports/${id}`);
  await expect(page.getByText("This was thrown away.")).toBeVisible();
  await look(page, "thrown-away");
});

for (const [name, body] of [
  ["pasted text", { from: "text", text: "Soup\n1 onion\nCook it.", url: null }],
  ["a recipe by AI", { from: "ai", text: "soup", highProtein: false }],
] as const)
  test(`${name}: Throw away deletes the words and the draft`, async ({
    page,
    problems,
  }) => {
    const id = await open(page, body);
    await expect(page.getByText(/, not saved yet/)).toBeVisible();
    const throwAway = async () => {
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Throw away" }).click();
    };
    // A failure is said, and the review stays.
    await page.route("**/rest/v1/imports*", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 400, json: { code: "23514", message: "no" } })
        : route.fallback(),
    );
    await throwAway();
    await expect(page.getByText("Not thrown away. Try again.")).toBeVisible();
    causedHere(problems);
    await page.unroute("**/rest/v1/imports*");
    await page.getByRole("button", { name: "Throw away" }).click();
    await expect(page).toHaveURL(/\/recipes$/);
    const { data } = await db
      .from("imports")
      .select("status, source_text, draft")
      .eq("id", id)
      .single()
      .throwOnError();
    expect(data).toEqual({
      status: "discarded",
      source_text: null,
      draft: null,
    });
    await expect(page.locator(`a[href="/imports/${id}"]`)).toHaveCount(0);
  });

test("pasted text that could not be read: typing it in throws it away", async ({
  page,
}) => {
  const id = await failed("refused", {
    source_type: "text",
    source_text: "Soup",
    photo_ids: [],
  });
  await page.goto(`/imports/${id}`);
  await page.getByRole("button", { name: "Type it in" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect.poll(() => statusOf(id)).toBe("discarded");
});

test("a label: the doubtful fields first, then the numbers as printed are saved", async ({
  page,
}) => {
  const id = await openLabel(page);
  await expect(page.getByLabel("Protein")).toHaveValue("18 g");
  await expect(page.getByText(FROM_PHOTO)).toBeVisible();
  await look(page, "label", { nutrition: true });
  // The photo is really shown, not only its place.
  await expect
    .poll(() =>
      page
        .getByAltText("The label")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Check 2 first" }).click();
  await expect(page.getByLabel("In the pack")).toBeFocused();
  await page.getByRole("button", { name: "That’s right" }).first().click();
  await page.getByLabel("Protein").fill("16");
  await page.getByLabel("Protein").press("Enter");
  await expect(page.getByLabel("Protein")).toHaveValue("16 g");
  await page.getByRole("button", { name: "The label" }).click();
  await look(page, "label-photo", { nutrition: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/home\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main")).toContainText("Natural skyr");
  const { data } = await db
    .from("products")
    .select("nutrition_source, protein_g, pack_g")
    .eq("id", importIdOf(page))
    .single()
    .throwOnError();
  expect(data).toEqual({
    nutrition_source: "label",
    protein_g: 10.67,
    pack_g: 150,
  });
  expect(await statusOf(id)).toBe("saved");
  await page.goto(`/imports/${id}`);
  await expect(page.getByRole("heading", { name: "Saved" })).toBeVisible();
  await look(page, "saved");
});

test("a label of a food that has another name here", async ({
  page,
  problems,
}) => {
  const id = await foodNamed("Skyr");
  await openLabel(page);
  await page.getByRole("button", { name: /A new food/ }).click();
  await look(page, "label-which", { nutrition: true });
  await page.getByRole("radio", { name: "Skyr", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Skyr" })).toBeVisible();
  await page.getByRole("button", { name: "That’s right" }).click();
  await page.route("**/rpc/save_import", (route) =>
    route.fulfill({ status: 400, json: { code: "P0001", message: "refused" } }),
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  causedHere(problems);
  await expect(page.getByLabel("Protein")).toHaveValue("18 g");
  await page.unroute("**/rpc/save_import");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`/home/${id}$`));
  await page.locator("main").getByText("Nutrition", { exact: true }).click();
  await expect(page.getByText(/^12 g/).first()).toBeVisible();
  const { data } = await db
    .from("products")
    .select("nutrition_source, protein_g")
    .eq("id", id)
    .single()
    .throwOnError();
  expect(data).toEqual({ nutrition_source: "label", protein_g: 12 });
});

test("saved without an answer, the recipe goes on asking", async ({ page }) => {
  await open(page, { from: "link", url: LINK });
  await expect(review(page)).toHaveText(TITLE);
  await expect(page.getByText("How many?")).toHaveCount(1);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  const asked = page.getByRole("link", { name: /How (many|much)\?/ });
  await expect(asked).toHaveCount(1);
  await look(page, "recipe-still-asks");
  await page.reload();
  await asked.click();
  await page.getByRole("dialog").getByLabel("How much").fill("3");
  await page.getByRole("dialog").getByLabel("How much").press("Enter");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
  await expect(asked).toHaveCount(0);
  const lines = await savedLines();
  expect(lines.filter((line) => line.grams === null)).toEqual([]);
});

/** An import that is read already, with what a model could have answered. */
async function ready(
  page: Page,
  row: { kind: "recipe" | "product"; source_type: "link" | "photo" },
  draft: StoredDraft,
) {
  const id = randomUUID();
  await db
    .from("imports")
    .insert({
      id,
      ...row,
      source_url: row.source_type === "link" ? LINK : null,
      photo_ids: row.source_type === "photo" ? [await uploaded(page)] : [],
      status: "ready",
      draft: StoredDraft.parse(draft),
    })
    .throwOnError();
  await page.goto(`/imports/${id}`);
  return id;
}

test("a drained weight is shown, and the button names what cannot be saved", async ({
  page,
}) => {
  const [label] = ImportDraft.parse(SAMPLE_ANSWERS["read-label"]).products;
  if (!label) throw new Error("No sample label");
  await ready(
    page,
    { kind: "product", source_type: "photo" },
    {
      type: "product",
      labels: [
        {
          ...label,
          product: {
            ...label.product,
            name: "Test yogurt",
            nutritionFor: "drained",
            netAmount: 400,
            drainedAmount: 4,
            piecesPerPack: 1_000_000,
            needsCheck: [],
          },
          existing: null,
          similar: [],
          newId: randomUUID(),
        },
      ],
    },
  );
  await expect(page.getByLabel("Drained weight")).toHaveValue("4 g");
  await expect(page.getByText("For the drained food")).toBeVisible();
  await look(page, "label-drained", { nutrition: true });
  await page.getByLabel("Protein").fill("16");
  await page.getByLabel("Protein").press("Enter");
  await page.getByRole("button", { name: "Check 1 first" }).click();
  await expect(page.getByLabel("Drained weight")).toBeFocused();
  await page.getByLabel("Drained weight").fill("240");
  await page.getByLabel("Drained weight").press("Enter");
  await expect(
    page.getByRole("button", { name: "Check the pieces in the pack" }),
  ).toBeDisabled();
  await page.getByLabel("Pieces in the pack").fill("4");
  await page.getByLabel("Pieces in the pack").press("Enter");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/home\/[0-9a-f-]{36}$/);
  const { data } = await db
    .from("products")
    .select("usable_fraction, piece_g, pack_g")
    .eq("name", "Test yogurt")
    .single()
    .throwOnError();
  expect(data).toEqual({ usable_fraction: 0.6, piece_g: 100, pack_g: 400 });
});

test("an amount that the page does not say is asked about, beside the line of the page", async ({
  page,
}) => {
  const line = "1/4 tsp flumpkin salt";
  const answer = {
    line: 1,
    originalText: "",
    name: "flumpkin salt",
    quantity: 500,
    unit: "g" as const,
    aisle: "spices_sauces" as const,
    state: "unspecified" as const,
    gramsPerUnitEstimate: null,
    preparation: null,
    optional: false,
    unclear: false,
  };
  await ready(
    page,
    { kind: "recipe", source_type: "link" },
    {
      type: "recipe",
      recipes: [
        reviewPage(
          {
            title: "Flumpkin soup",
            servings: 4,
            totalMinutes: 20,
            lines: [line, "1 l flumpkin broth"],
            steps: ["Cook the soup."],
            statedPerServing: [],
          },
          {
            shortTitle: "Soup",
            slots: ["dinner"],
            stepTitles: ["Cook"],
            components: [
              {
                name: "Soup",
                role: "mixed",
                ingredients: [
                  answer,
                  {
                    ...answer,
                    line: 2,
                    name: "flumpkin broth",
                    quantity: 1,
                    unit: "l",
                  },
                ],
              },
            ],
          },
          { foods: [], aliases: new Map(), usedBarcodes: new Set() },
        ),
      ],
    },
  );
  await expect(review(page)).toHaveText("Flumpkin soup");
  await expect(page.getByText("Is this right?")).toHaveCount(1);
  await expect(page.getByText("500 g")).toBeHidden();
  await look(page, "recipe-other-amount");
  await page.getByRole("button", { name: /Is this right/ }).click();
  await expect(page.getByRole("dialog")).toContainText(line);
  await look(page, "recipe-other-amount-line");
});

const failed = async (
  code: string,
  row: {
    kind?: "recipe" | "product" | "stock";
    source_type?: string;
    source_url?: string;
    source_text?: string;
    photo_ids?: string[];
  } = {},
) => {
  const id = randomUUID();
  await db
    .from("imports")
    .insert({
      id,
      kind: "recipe",
      source_type: "photo",
      status: "failed",
      error_code: code,
      photo_ids: row.source_url ? [] : [randomUUID()],
      ...row,
    })
    .throwOnError();
  return id;
};

const REASONS: [code: string, text: string, again: boolean][] = [
  ["timeout", "Reading took too long.", true],
  ["provider_down", "Reading took too long.", true],
  ["rate_limited", "Too many requests. Try again in a minute.", true],
  ["budget_reached", "The monthly AI budget is used up.", false],
  ["config", "Something is wrong on our side.", false],
  ["refused", "This could not be read automatically.", true],
  ["too_long", "This could not be read automatically.", true],
  ["bad_output", "This could not be read automatically.", true],
  ["unreadable", "This photo is too blurry to read.", false],
  ["unknown", "Something is wrong on our side.", false],
];
test("every failure says what happened and can be typed in", async ({
  page,
}) => {
  test.setTimeout(90_000);
  for (const [code, text, again] of REASONS) {
    await page.goto(`/imports/${await failed(code)}`);
    await expect(page.getByText(text)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Type it in" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(
      again ? 1 : 0,
    );
    await look(page, `failed-${code}`);
  }
  const id = importIdOf(page);
  await page.getByRole("button", { name: "Type it in" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}\/edit$/);
  await expect.poll(() => statusOf(id)).toBe("discarded");
});

test("Try again reads the same source once more", async ({ page }) => {
  const id = await failed("timeout", { source_type: "link", source_url: LINK });
  await page.goto(`/imports/${id}`);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(review(page)).toHaveText(TITLE);
});

test("a site that lets nobody in: the pasted text keeps the link", async ({
  page,
}) => {
  const link = "https://blocked.recipe.test/fajitas";
  const id = await open(page, { from: "link", url: link });
  await expect(
    page.getByText("This site does not let us read the page."),
  ).toBeVisible();
  await look(page, "blocked");
  await page
    .getByLabel("Text of the recipe")
    .fill("Fajitas\n1.5 lb chicken breast\nFry it.");
  await look(page, "blocked-paste");
  await page.getByRole("button", { name: "Read this text" }).click();
  await expect(review(page)).toHaveText(TITLE);
  await expect.poll(() => statusOf(id)).toBe("discarded");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  expect(await fajitas()).toMatchObject([{ source_url: link }]);
});

test("a label that could not be read is typed in", async ({ page }) => {
  const id = await failed("config", {
    kind: "product",
    photo_ids: [await uploaded(page)],
  });
  await page.goto(`/imports/${id}`);
  await page.getByRole("button", { name: "Type it in" }).click();
  await expect(page.getByRole("button", { name: "Add a name" })).toBeDisabled();
  await look(page, "label-typed", { nutrition: true });
  await page.getByLabel("Name").fill("Test yogurt");
  for (const [name, value] of [
    ["Protein", "10"],
    ["Calories", "60"],
    ["Carbs", "4"],
    ["Fat", "0"],
    ["Serving size", "100"],
  ] as const)
    await page.getByLabel(name, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/home\/[0-9a-f-]{36}$/);
  const { data } = await db
    .from("products")
    .select("name, protein_g, kcal")
    .eq("id", importIdOf(page))
    .single()
    .throwOnError();
  expect(data).toEqual({ name: "Test yogurt", protein_g: 10, kcal: 60 });
  await expect.poll(() => statusOf(id)).toBe("discarded");
});

test("a failed save keeps what was changed", async ({ page, problems }) => {
  await open(page, { from: "link", url: LINK });
  await edit(page);
  await titleField(page).fill("My soup");
  await page.getByLabel("Add an ingredient").first().fill("200 g flumpkin");
  const sent: string[][] = [];
  const Foods = z.object({
    p: z.object({ products: z.array(z.object({ id: z.string() })) }),
  });
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("save_import"))
      sent.push(
        Foods.parse(request.postDataJSON()).p.products.map(({ id }) => id),
      );
  });
  await page.route("**/rpc/save_import", (route) =>
    route.fulfill({ status: 400, json: { code: "P0001", message: "refused" } }),
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  causedHere(problems);
  await expect(titleField(page)).toHaveValue("My soup");
  await page.unroute("**/rpc/save_import");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "My soup" })).toBeVisible();
  // What was typed became a food once: the answer to the first try could have been lost on the way.
  expect(sent).toHaveLength(2);
  expect(sent[0]?.length).toBeGreaterThan(1);
  expect(sent[1]).toEqual(sent[0]);
});

test("a search that cannot be sent, and a search without AI", async ({
  page,
  problems,
}) => {
  await page.goto("/recipes/new?q=soup");
  await page.route("**/api/recipes/search", (route) => route.abort());
  const search = page.getByRole("button", { name: /Search the web/ });
  await search.click();
  await expect(page.getByText(/Nothing was sent/)).toBeVisible();
  causedHere(problems);
  await page.unroute("**/api/recipes/search");
  await page.route("**/api/recipes/search", (route) =>
    route.fulfill({ json: { ok: false, code: "config" } }),
  );
  await search.click();
  await expect(page.getByText("Something is wrong on our side.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Type it in/ })).toBeVisible();
  await look(page, "search-failed");
});

test("the other phone throws it away while it is being read", async ({
  page,
  secondPhone,
  problems,
}) => {
  watch(secondPhone.context(), problems);
  const id = await open(page, { from: "link", url: LINK });
  await secondPhone.goto(`/imports/${id}`);
  await secondPhone.getByRole("button", { name: "Cancel" }).click();
  await secondPhone.getByRole("button", { name: "Throw away" }).click();
  await expect(secondPhone).toHaveURL(/\/recipes$/);
  await expect(page.getByText("This was thrown away.")).toBeVisible();
  // The answer that arrives later changes nothing.
  await page.waitForTimeout(2500);
  expect(await statusOf(id)).toBe("discarded");
});

test("both phones save the same review: one recipe", async ({
  page,
  secondPhone,
  problems,
}) => {
  watch(secondPhone.context(), problems);
  // Without live updates this phone cannot know that the other one was faster.
  await secondPhone.routeWebSocket(/realtime/, () => {});
  const id = await open(page, { from: "link", url: LINK });
  await secondPhone.goto(`/imports/${id}`);
  await expect(review(page)).toHaveText(TITLE);
  await edit(secondPhone);
  await titleField(secondPhone).fill("My soup");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  await secondPhone.getByRole("button", { name: "Save" }).click();
  await expect(
    secondPhone.getByText("This was saved on the other phone already."),
  ).toBeVisible();
  await expect(secondPhone).toHaveURL(page.url());
  await expect(secondPhone.getByRole("heading", { name: TITLE })).toBeVisible();
  expect(await fajitas()).toHaveLength(1);
});

test("photos of food at home become a review of what is there", async ({
  page,
}) => {
  // The review itself is tested in kitchen.spec.ts. This is the way from the photo to it.
  const id = await open(page, {
    from: "photo",
    kind: "stock",
    photoIds: [await uploaded(page)],
    productId: null,
  });
  await expect.poll(() => statusOf(id), { timeout: 15_000 }).toBe("ready");
  const { data } = await db
    .from("imports")
    .select("draft")
    .eq("id", id)
    .single()
    .throwOnError();
  const draft = StoredDraft.parse(data.draft);
  if (draft.type !== "stock") throw new Error("not a stock draft");
  expect(draft.items).toHaveLength(6);
  await expect(page.getByRole("button", { name: /Save/ })).toBeVisible();
  await expect(page.getByText(FROM_PHOTO)).toBeVisible();
  await look(page, "stock");
});

test("somebody else's import is not there, and an address that is none", async ({
  page,
}) => {
  for (const id of [randomUUID(), "nothing"]) {
    await page.goto(`/imports/${id}`);
    await expect(page.getByText("This is no longer here.")).toBeVisible();
  }
  await look(page, "gone");
});

test("a typed meal: the answer says that it is a sample", async ({ page }) => {
  const response = await page.request.post("/api/meals/typed", {
    data: { text: "two tacos" },
  });
  expect(await response.json()).toMatchObject({ ok: true, isSample: true });
});

emptyTest("an empty household", async ({ page }) => {
  await page.goto("/recipes/new?q=soup");
  await expect(
    page.getByRole("button", { name: /Search the web/ }),
  ).toBeVisible();
  await look(page, "words-empty-household");
});
