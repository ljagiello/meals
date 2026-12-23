import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { productJson } from "../src/domain/rpc";
import { newFood } from "../src/features/imports/food-facts";
import { StoredDraft } from "../src/features/imports/stored-draft";
import { PRODUCTS } from "../tests/database/sample";
import { type Client, signIn } from "../tests/support/local";
import { checkLook } from "./look";
import { expect, signedInTest } from "./test";

// All AI answers here are the fixed samples of src/features/imports/samples.ts. No model is asked.
const test = signedInTest("imports");
const emptyTest = signedInTest("empty", { food: false });

let db: Client;
test.beforeAll(async () => {
  db = (await signIn("imports")).client;
});
/** Every test starts with the sample food only: a food that an earlier test saved would be found again, and nothing new made. */
test.beforeEach(async () => {
  await db.from("imports").delete().neq("id", randomUUID()).throwOnError();
  await db
    .from("recipes")
    .delete()
    .in("title", ["Chicken fajitas", "Turkey and white bean chili", "My soup"])
    .throwOnError();
  await db.from("product_aliases").delete().neq("alias", "none").throwOnError();
  const sample = Object.values(PRODUCTS).map(({ name }) => `"${name}"`);
  await db
    .from("products")
    .delete()
    .not("name", "in", `(${sample.join(",")})`)
    .throwOnError();
});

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
const LINK = "https://www.example.com/chicken-fajitas";
/** Next keeps pages that were left alive and hidden, so only what is shown counts. */
const review = (page: Page) => page.getByRole("textbox", { name: "Title" });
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
const fajitas = async () => {
  const { data } = await db
    .from("recipes")
    .select("id, source_url, servings")
    .eq("title", "Chicken fajitas")
    .throwOnError();
  return data;
};

/** Name, amount, unit, grams and where the numbers of the food come from. */
const savedLines = async () => {
  const { data } = await db
    .from("recipe_ingredients")
    .select(
      "quantity, unit, grams, products (name, nutrition_source), recipe_components!inner (recipes!inner (title))",
    )
    .eq("recipe_components.recipes.title", "Chicken fajitas")
    .throwOnError();
  return data
    .map((row) => [
      row.products.name,
      row.quantity,
      row.unit,
      row.grams,
      row.products.nutrition_source,
    ])
    .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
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
  await expect(review(page)).toHaveValue("Chicken fajitas");
  await expect(page.getByText("From a link, not saved yet")).toBeVisible();
  await look(page, "recipe-review");

  await page
    .getByRole("button", { name: /Red bell peppers.*How many/ })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await look(page, "recipe-question");
  await page.getByLabel("How much").fill("3");
  await page.getByLabel("How much").press("Enter");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("How many?")).toBeHidden();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { name: "Chicken fajitas" }),
  ).toBeVisible();
  expect(await fajitas()).toMatchObject([{ source_url: LINK, servings: 4 }]);
  // Three foods were not saved before. The everyday ones bring their numbers, the mix waits for a label.
  expect(await savedLines()).toEqual([
    ["Chicken breast", 1.5, "lb", 680.4, "generic"],
    ["Fajita seasoning", 1, "tbsp", 8, "missing"],
    ["Flour tortillas", 8, "piece", 392, "generic"],
    ["Olive oil", 2, "tbsp", 27.6, "generic"], // 2 x 15 ml x 0.92
    ["Onions", 1, "piece", 135, "generic"], // 150 g as bought, 90% of it is eaten
    ["Red bell peppers", 3, "piece", 357, "generic"],
  ]);

  await page.goto("/recipes");
  await page.getByPlaceholder(FIELD).fill(LINK);
  await page.getByPlaceholder(FIELD).press("Enter");
  await expect(page.getByText("You have this recipe.")).toBeVisible();
  await look(page, "have-it");
  await page.getByRole("link", { name: /Chicken fajitas/ }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  expect(await fajitas()).toHaveLength(1);
});

test("a food with another name here: the answer is used and remembered", async ({
  page,
}) => {
  const id = randomUUID();
  await db
    .rpc("save_product", { p: productJson(newFood({ id, name: "Seasoning" })) })
    .throwOnError();
  await open(page, { from: "link", url: LINK });
  await page
    .getByRole("button", { name: /Fajita seasoning.*Which one/ })
    .click();
  await look(page, "recipe-which");
  await page.getByRole("button", { name: /^Seasoning\s*Use$/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("heading", { name: "Chicken fajitas" }),
  ).toBeVisible();
  const names = (await savedLines()).map(([name]) => name);
  expect(names).toContain("Seasoning");
  expect(names).not.toContain("Fajita seasoning");
  const { data } = await db
    .from("product_aliases")
    .select("alias, product_id")
    .throwOnError();
  expect(data).toEqual([{ alias: "fajita seasoning", product_id: id }]);

  // Next time nobody is asked.
  await db
    .from("recipes")
    .delete()
    .eq("title", "Chicken fajitas")
    .throwOnError();
  await open(page, { from: "link", url: LINK });
  await expect(
    page.getByRole("button", { name: /1 tbsp\s*Seasoning$/ }),
  ).toBeVisible();
  await expect(page.getByText("Which one?")).toBeHidden();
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
  await expect(review(page)).toHaveValue("Chicken fajitas");
});

test("two recipes in one photo: one after the other, saved together", async ({
  page,
}) => {
  const id = await open(page, { from: "link", url: LINK });
  await expect(review(page)).toHaveValue("Chicken fajitas");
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
          recipes: [copy("Chicken fajitas"), copy("My soup")],
        },
      })
      .throwOnError();
    await page.goto(`/imports/${both}`);
    await expect(page.getByText("1 of 2")).toBeVisible();
  };
  const titles = async () =>
    (
      await db
        .from("recipes")
        .select("title")
        .in("title", ["Chicken fajitas", "My soup"])
        .order("title")
        .throwOnError()
    ).data.map((row) => row.title);

  await insert();
  await page.getByRole("button", { name: "Leave this one out" }).click();
  await expect(review(page)).toHaveValue("My soup");
  // Nothing would be left to save.
  await expect(
    page.getByRole("button", { name: "Leave this one out" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "My soup" })).toBeVisible();
  expect(await titles()).toEqual(["My soup"]);
  await db.from("recipes").delete().eq("title", "My soup").throwOnError();

  await insert();
  await look(page, "two-first");
  await page.getByRole("button", { name: "Next recipe" }).click();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expect(review(page)).toHaveValue("My soup");
  expect(await titles()).toEqual([]);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  expect(await titles()).toEqual(["Chicken fajitas", "My soup"]);
});

test("words: saved recipes, the web, AI, or typed in", async ({ page }) => {
  await page.goto("/recipes/new?q=fajitas");
  await look(page, "words");
  await page.getByRole("button", { name: /Search the web/ }).click();
  const hit = page.getByRole("button", { name: /example\.(com|org)/ }).first();
  await expect(hit).toBeVisible();
  await look(page, "hits");
  await hit.click();
  await expect(page.getByText("From the web, not saved yet")).toBeVisible();

  await page.goBack();
  await page.getByRole("button", { name: /Write one with AI/ }).click();
  await page.getByRole("checkbox", { name: "High protein" }).click();
  await look(page, "wish");
  await page.getByRole("button", { name: "Write a recipe" }).click();
  await expect(page.getByText("Written by AI, not saved yet")).toBeVisible();
  await look(page, "ai-review");
  // Closed, so that nobody has to read it.
  await expect(page.getByText("Protein per serving")).toBeHidden();
  await page.getByText("Nutrition", { exact: true }).click();
  await look(page, "ai-nutrition", { nutrition: true });

  // The sheet of the page that was left does not stand open.
  await page.goBack();
  await expect(page.getByRole("button", { name: /Write one/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: /Type it in/ }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}\/edit\?title=fajitas/);
  await expect(review(page)).toHaveValue("fajitas");
});

test("a photo of a recipe; Cancel asks once and deletes the photo", async ({
  page,
}) => {
  await page.goto("/recipes/new");
  await page.locator("input[type=file]").setInputFiles(await picture(page));
  await expect(page).toHaveURL(/\/imports\//);
  await expect(page.getByText("From your photo, not saved yet")).toBeVisible();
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

test("a label: the doubtful fields first, then the numbers as printed are saved", async ({
  page,
}) => {
  const id = await openLabel(page);
  await expect(page.getByLabel("Protein")).toHaveValue("18 g");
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

test("a label of a food that has another name here", async ({ page }) => {
  const id = randomUUID();
  await db
    .rpc("save_product", { p: productJson(newFood({ id, name: "Skyr" })) })
    .throwOnError();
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
  await expect(page.getByLabel("Protein")).toHaveValue("18 g");
  await page.unroute("**/rpc/save_import");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(new RegExp(`/home/${id}$`));
  await page.getByText("Nutrition", { exact: true }).click();
  await expect(page.getByText(/^12 g/).first()).toBeVisible();
  const { data } = await db
    .from("products")
    .select("nutrition_source, protein_g")
    .eq("id", id)
    .single()
    .throwOnError();
  expect(data).toEqual({ nutrition_source: "label", protein_g: 12 });
});

const failed = async (
  code: string,
  row: {
    kind?: "recipe" | "product" | "stock";
    source_type?: string;
    source_url?: string;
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
  await expect(review(page)).toHaveValue("Chicken fajitas");
});

test("a site that lets nobody in: the pasted text keeps the link", async ({
  page,
}) => {
  const link = "https://blocked.example.com/fajitas";
  const id = await open(page, { from: "link", url: link });
  await expect(
    page.getByText("This site does not let us read the page."),
  ).toBeVisible();
  await look(page, "blocked");
  await page
    .getByLabel("Text of the recipe")
    .fill("Chicken fajitas\n1.5 lb chicken breast\nFry it.");
  await look(page, "blocked-paste");
  await page.getByRole("button", { name: "Read this text" }).click();
  await expect(review(page)).toHaveValue("Chicken fajitas");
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
  await page.getByLabel("Name").fill("Skyr");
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
  expect(data).toEqual({ name: "Skyr", protein_g: 10, kcal: 60 });
  await expect.poll(() => statusOf(id)).toBe("discarded");
});

test("a failed save keeps what was changed", async ({ page }) => {
  await open(page, { from: "link", url: LINK });
  await review(page).fill("My soup");
  await page.route("**/rpc/save_import", (route) =>
    route.fulfill({ status: 400, json: { code: "P0001", message: "refused" } }),
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not saved. Try again.")).toBeVisible();
  await expect(review(page)).toHaveValue("My soup");
  await page.unroute("**/rpc/save_import");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "My soup" })).toBeVisible();
});

test("a search that cannot be sent, and a search without AI", async ({
  page,
}) => {
  await page.goto("/recipes/new?q=soup");
  await page.route("**/api/recipes/search", (route) => route.abort());
  const search = page.getByRole("button", { name: /Search the web/ });
  await search.click();
  await expect(page.getByText(/Nothing was sent/)).toBeVisible();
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
}) => {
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
}) => {
  // Without live updates this phone cannot know that the other one was faster.
  await secondPhone.routeWebSocket(/realtime/, () => {});
  const id = await open(page, { from: "link", url: LINK });
  await secondPhone.goto(`/imports/${id}`);
  await expect(review(page)).toHaveValue("Chicken fajitas");
  await review(secondPhone).fill("My soup");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  await secondPhone.getByRole("button", { name: "Save" }).click();
  await expect(
    secondPhone.getByText("This was saved on the other phone already."),
  ).toBeVisible();
  await expect(secondPhone).toHaveURL(page.url());
  await expect(
    secondPhone.getByRole("heading", { name: "Chicken fajitas" }),
  ).toBeVisible();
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
  await expect(page.getByText(/broccoli/i).first()).toBeVisible();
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

emptyTest("an empty household", async ({ page }) => {
  await page.goto("/recipes/new?q=soup");
  await expect(
    page.getByRole("button", { name: /Search the web/ }),
  ).toBeVisible();
  await look(page, "words-empty-household");
});
