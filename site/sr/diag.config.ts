/* The VoiceOver live-region diagnostic (live-regions.diag.ts): the
   nightly screen-reader config with its own test files, the fixture
   server beside the site preview, no retries (a retry would hide the
   misses being counted) and room for the trials. Run by hand on a Mac,
   never from a workflow: `npm run test:sr:diag --workspace site --
   --project voiceover` after a site build and `@guidepup/setup`
   (sr/mac-setup.sh does both). */
import base from "./playwright.config";
import { FIXTURE_PORT } from "./fixtures/variants.ts";

const servers = [base.webServer ?? []].flat();

export default {
  ...base,
  testMatch: "*.diag.ts",
  retries: 0,
  timeout: 60 * 60 * 1000,
  webServer: [
    ...servers,
    {
      command: "node fixtures/server.ts",
      cwd: ".",
      url: `http://127.0.0.1:${String(FIXTURE_PORT)}/live-regions/`,
      reuseExistingServer: false,
      timeout: 30 * 1000,
    },
  ],
};
