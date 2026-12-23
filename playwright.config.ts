import { defineConfig, devices } from "@playwright/test";

const { defaultBrowserType: _, ...iPhone } = devices["iPhone 15"];

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  fullyParallel: false, // the tests of one file share a household
  workers: 4,
  use: {
    ...iPhone,
    baseURL: "http://127.0.0.1:3000",
    // CI uses Safari's engine. On a laptop the installed Chrome is enough: no browser to download.
    ...(process.env.CI
      ? { browserName: "webkit" as const }
      : { browserName: "chromium" as const, channel: "chrome" }),
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm start",
    url: "http://127.0.0.1:3000/login",
    reuseExistingServer: !process.env.CI,
  },
});
