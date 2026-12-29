import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: { include: ["tests/**/*.test.ts"], globalSetup: "tests/setup.ts", testTimeout: 30_000, fileParallelism: false },
});
