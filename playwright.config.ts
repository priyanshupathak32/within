import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  // On GitHub each failure is also shown on the run page, readable without signing in.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    browserName: (process.env.BROWSER as "chromium" | "firefox" | "webkit") || "chromium",
    baseURL: "http://localhost:3200",
    timezoneId: "Asia/Kolkata",
    serviceWorkers: "block", // Only offline.spec.ts wants it; elsewhere it would hide requests from the tests.
    viewport: { width: 1200, height: 860 },
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: { command: "node e2e/server.mjs", url: "http://localhost:3200/api/health", timeout: 60_000 },
});
