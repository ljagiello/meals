import { test as base, expect } from "@playwright/test";
import { fill } from "../tests/support/fill";
import { signIn } from "../tests/support/local";

export { expect };

/** A page of the app, signed in as an adult of one sample household. Each spec file uses its own household. */
export const signedInTest = (
  household: string,
  what: { food?: boolean } = {},
) =>
  base.extend<{ secondPhone: import("@playwright/test").Page }>({
    context: async ({ context }, use) => {
      await fill(household, what);
      const { cookies } = await signIn(household, 1);
      await context.addCookies(
        cookies.map((cookie) => ({ ...cookie, url: "http://127.0.0.1:3000" })),
      );
      await use(context);
    },
    /** The other adult, in a browser of their own. */
    secondPhone: async ({ browser, context }, use) => {
      await context.pages(); // the household is filled first
      const { cookies } = await signIn(household, 2);
      const other = await browser.newContext();
      await other.addCookies(
        cookies.map((cookie) => ({ ...cookie, url: "http://127.0.0.1:3000" })),
      );
      await use(await other.newPage());
      await other.close();
    },
  });
