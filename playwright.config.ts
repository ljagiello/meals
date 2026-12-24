import { defineConfig, devices } from "@playwright/test";

const { defaultBrowserType: _, ...iPhone } = devices["iPhone 15"];

// Several runs at the same time: each empties its own folder at the start, not that of the others.
process.env.TEST_RUN ??= String(process.pid);

export default defineConfig({
  outputDir: `test-results/${process.env.TEST_RUN}`,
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
    env: { MEALS_SAMPLE_AI: "1" }, // fixed sample answers; only works with a local Supabase
    // A file, not a page: while somebody edits code, the dev server is up even if a page does not compile.
    url: "http://127.0.0.1:3000/icon.svg",
    reuseExistingServer: !process.env.CI,
  },
});
