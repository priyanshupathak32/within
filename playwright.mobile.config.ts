import base from "./playwright.config";

/** The phone app's own screens, run in a browser against the real server. */
export default {
  ...base,
  testDir: "e2e-mobile",
  use: { ...base.use, baseURL: "http://localhost:3300", viewport: { width: 390, height: 844 } },
  webServer: [
    { command: "node e2e/server.mjs", url: "http://localhost:3200/api/health", timeout: 60_000 },
    { command: "node e2e-mobile/serve.mjs", url: "http://localhost:3300", timeout: 30_000 },
  ],
};
