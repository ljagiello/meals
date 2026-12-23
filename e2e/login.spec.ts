// The gate, on the real login server: who sees what, in every state between "signed out" and "member".
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  test,
} from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { localStack, signIn } from "../tests/support/local";
import { checkLook } from "./look";

const APP = "http://127.0.0.1:3000";
const PHOTO = `/photos/${crypto.randomUUID()}/full`;
const ID = crypto.randomUUID();

const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" });
/** "/recipes/<uuid>" for every page.tsx: a new page is tested without a change here. */
const addressOf = (file: string) =>
  `/${file.replace(/\/?(page\.tsx|route\.ts)$/, "")}`
    .replace(/\/\([^)]+\)/g, "")
    .replace(/\[date\]/g, "2026-12-22")
    .replace(/\[size\]/g, "full")
    .replace(/\[[^\]]+\]/g, ID) || "/";
const OPEN = ["/login", "/not-set-up"];
const PAGES = routes
  .filter((file) => file.endsWith("page.tsx"))
  .map(addressOf)
  .filter((address) => !OPEN.includes(address));
/** Every method of every route handler, except the one that Google sends people back to. */
const HANDLERS = routes
  .filter((file) => file.endsWith("route.ts") && !file.startsWith("auth/"))
  .flatMap((file) =>
    [
      ...readFileSync(`src/app/${file}`, "utf8").matchAll(
        /export (?:async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g,
      ),
    ].map(([, method = "GET"]) => ({ method, address: addressOf(file) })),
  );

async function enter(context: BrowserContext, household: string) {
  const session = await signIn(household);
  await context.addCookies(
    session.cookies.map((cookie) => ({ ...cookie, url: APP })),
  );
  return session;
}
const answers = async (request: APIRequestContext) => {
  const out: Record<string, number> = {};
  for (const { method, address } of HANDLERS)
    out[`${method} ${address}`] = (
      await request.fetch(address, { method, maxRedirects: 0 })
    ).status();
  return out;
};
const all = (status: number) =>
  Object.fromEntries(
    HANDLERS.map(({ method, address }) => [`${method} ${address}`, status]),
  );

test("the lists of pages and handlers are not empty", () => {
  expect(PAGES).toContain("/shopping");
  expect(HANDLERS).toContainEqual({
    method: "GET",
    address: `/photos/${ID}/full`,
  });
});

test.describe("signed out", () => {
  test("every page leads to the login screen", async ({ page, request }) => {
    for (const address of [...PAGES, "/not-set-up"]) {
      const answer = await request.get(address, { maxRedirects: 0 });
      expect(answer.status(), address).toBe(307);
      expect(answer.headers().location, address).toMatch(/\/login$/);
      expect(answer.headers()["cache-control"], address).toContain("no-store");
    }
    await page.goto("/shopping");
    // Page content, not the URL: Next can stream a page before it redirects.
    await expect(
      page.getByRole("button", { name: "Sign in with Google" }),
    ).toBeVisible();
    await checkLook(page);
  });

  test("photos and the API answer 401", async ({ request }) => {
    expect(await answers(request)).toEqual(all(401));
    expect((await request.get("/api/anything")).status()).toBe(401);
  });

  test("the files that exist are open; an address that only looks like a file is not", async ({
    request,
  }) => {
    const files = [
      ...routes.filter((file) => /^(apple-)?icon\.|^favicon\./.test(file)),
      ...(existsSync("public") ? readdirSync("public") : []), // git keeps no empty folder
    ];
    expect(files.sort()).toEqual(["apple-icon.png", "icon.svg"]);
    for (const file of files) {
      const answer = await request.get(`/${file}`, { maxRedirects: 0 });
      expect(answer.status(), file).toBe(200);
      expect(answer.headers()["content-type"], file).toContain("image/");
    }
    for (const address of [
      "/recipes/x.png",
      `/recipes/${ID}.svg`,
      "/recipes/icon.svg",
      "/icon.svg/x",
      "/shopping.png",
      "/x.webmanifest",
      "/favicon.ico",
      "/robots.txt",
    ]) {
      const answer = await request.get(address, { maxRedirects: 0 });
      expect(answer.status(), address).toBe(307);
      expect(answer.headers().location, address).toMatch(/\/login$/);
    }
    expect((await request.get("/api/x.png")).status()).toBe(401);
    expect((await request.get(`/photos/${ID}/full.png`)).status()).toBe(401);
  });

  test("a session with a changed signature counts as signed out", async ({
    context,
    request,
  }) => {
    const { cookies } = await signIn("nobody");
    const session = JSON.parse(
      Buffer.from(
        cookies
          .map(({ value }) => value)
          .join("")
          .replace("base64-", ""),
        "base64url",
      ).toString(),
    );
    const [head, body, signature] = session.access_token.split(".");
    session.access_token = `${head}.${body}.${[...signature].reverse().join("")}`;
    const name = cookies[0]?.name.replace(/\.\d+$/, "") ?? "";
    const value = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
    await context.addCookies([{ name, value, url: APP }]);
    const cookie = `${name}=${value}`;
    const answer = await request.get("/", {
      headers: { cookie },
      maxRedirects: 0,
    });
    expect(answer.status()).toBe(307);
    expect((await request.get(PHOTO, { headers: { cookie } })).status()).toBe(
      401,
    );
  });
});

test.describe("signing in", () => {
  test("the button goes to Google and asks for the right domain", async ({
    page,
  }) => {
    let asked: URL | undefined;
    await page.route("**/auth/v1/authorize**", (route) => {
      asked = new URL(route.request().url());
      return route.fulfill({ body: "Google" });
    });
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await expect(page.getByText("Google", { exact: true })).toBeVisible();
    expect(asked?.searchParams.get("provider")).toBe("google");
    expect(asked?.searchParams.get("hd")).toBe("jagiello.org");
    expect(asked?.searchParams.get("redirect_to")).toBe(`${APP}/auth/callback`);
  });

  test("a refused account reads a plain message, and nothing from the address bar", async ({
    page,
  }) => {
    await page.goto(
      "/auth/callback?error=access_denied&error_description=Call+this+number",
    );
    await expect(
      page.getByText("This Google account can’t open this app."),
    ).toBeVisible();
    await expect(page.getByText("Call this number")).toHaveCount(0);
    await checkLook(page);
    await page.goto("/auth/callback?code=not-a-real-code");
    await expect(
      page.getByText("This Google account can’t open this app."),
    ).toBeVisible();
  });

  test("the login server gives an account outside the list no session", async () => {
    const { admin, url, publishable } = localStack();
    // The secret key can create any account. It still gets no token: the second hook refuses.
    const email = `outsider-${crypto.randomUUID()}@jagiello.org`;
    const { data } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
    });
    try {
      const link = await admin.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      const visitor = createClient(url, publishable);
      const answer = await visitor.auth.verifyOtp({
        type: "magiclink",
        token_hash: link.data.properties?.hashed_token ?? "",
      });
      expect(answer.error?.status).toBe(403);
      expect(answer.error?.message).toContain("This app is private");
      expect(answer.data.session).toBeNull();
    } finally {
      if (data.user) await admin.auth.admin.deleteUser(data.user.id);
    }
  });
});

test.describe("signed in, but in no household", () => {
  test("every page says that the account isn’t set up yet", async ({
    context,
    page,
  }) => {
    test.slow(); // the development server compiles each page on its first visit
    await enter(context, "nobody");
    for (const address of PAGES) {
      await page.goto(address);
      await expect(
        page.getByRole("heading", { name: "This account isn’t set up yet" }),
        address,
      ).toBeVisible();
    }
    await expect(page.getByText("nobody.1@jagiello.org")).toBeVisible();
    await checkLook(page);
    await page.getByRole("link", { name: "Check again" }).click();
    await expect(page.getByText("nobody.1@jagiello.org")).toBeVisible();
  });

  test("photos and the API answer 401", async ({ context }) => {
    await enter(context, "nobody");
    expect(await answers(context.request)).toEqual(all(401));
  });

  test("another account can be used", async ({ context, page }) => {
    await enter(context, "nobody");
    await page.goto("/not-set-up");
    await page.getByRole("button", { name: "Use another account" }).click();
    await expect(
      page.getByRole("button", { name: "Sign in with Google" }),
    ).toBeVisible();
    expect((await context.cookies()).filter(({ value }) => value).length).toBe(
      0,
    );
  });
});

test("a member sees a kept photo, privately; an unknown or wrong address is 404", async ({
  context,
  browser,
}) => {
  const { client } = await enter(context, "household");
  const id = crypto.randomUUID();
  const path = `${id}/thumb.jpg`;
  const bucket = client.storage.from("recipe-photos");
  const { error } = await bucket.upload(path, new Uint8Array([255, 216, 255]), {
    contentType: "image/jpeg",
  });
  expect(error).toBeNull();
  try {
    const photo = await context.request.get(`/photos/${id}/thumb`);
    expect(photo.status()).toBe(200);
    expect(photo.headers()["cache-control"]).toMatch(/^private/);
    expect(photo.headers()["content-type"]).toBe("image/jpeg");
    expect((await context.request.get(PHOTO)).status()).toBe(404);
    for (const wrong of [`/photos/${id}/huge`, "/photos/..%2Fx/thumb"])
      expect((await context.request.get(wrong)).status(), wrong).toBe(404);

    const stranger = await browser.newContext({ baseURL: APP });
    expect((await stranger.request.get(`/photos/${id}/thumb`)).status()).toBe(
      401,
    );
    await enter(stranger, "nobody");
    expect((await stranger.request.get(`/photos/${id}/thumb`)).status()).toBe(
      401,
    );
    await stranger.close();
  } finally {
    await bucket.remove([path]);
  }
});
