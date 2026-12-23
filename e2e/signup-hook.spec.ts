import { expect, test } from "@playwright/test";
import { localStack } from "../tests/support/local";

// The auth server runs the signup hook for accounts created with the secret key too, so this needs no Google.
// It fails if the hook is missing from config.jsonc, disabled, or points to the wrong function.
test("the signup hook refuses an account that is not from Google", async () => {
  const { admin } = localStack();
  const email = `outsider-${crypto.randomUUID()}@example.com`;
  const { error } = await admin.auth.admin.generateLink({
    type: "signup",
    email,
    password: crypto.randomUUID(),
  });
  expect(error?.status).toBe(403);
  expect(error?.message).toContain("This app is private");
  const { data } = await admin.auth.admin.listUsers();
  expect(data.users.map((user) => user.email)).not.toContain(email);
});
