import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The view smoke test drives a software-rendered browser, which is slow under load:
    // launching or closing it can take well over Vitest's 5 s test and 10 s hook defaults.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
