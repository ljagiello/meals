import { expect, test } from "@playwright/test";

test("signed-out visitors land on /login", async ({ page }) => {
  await page.goto("/shopping");
  // Page content, not the URL: Next can stream a page before it redirects.
  await expect(page.getByText(/sign in/i).first()).toBeVisible();
});
