import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, ".claude/**", "prototype/**"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
