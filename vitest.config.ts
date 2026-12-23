import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reportOnFailure: true,
      reporter: ["text", "json-summary", "json"],
      // A small library: every line and branch is tested.
      thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
    },
  },
});
