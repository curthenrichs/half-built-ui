import { defineConfig } from "vitest/config";

/* The browser suites' own config (the test:browser script). It turns
   the suites' BROWSER_TESTS gate on, so `npm run test:browser` runs
   them or fails; it can never pass with every test skipped. Plain
   `npm test` at the root keeps site/vitest.config.ts, where the gate
   stays off and the suites skip without a build or a browser. */
export default defineConfig({
  test: {
    env: { BROWSER_TESTS: "1" },
    globalSetup: ["./test/fresh-dist.setup.ts"],
  },
});
