/* The nightly screen-reader runs (.github/workflows/screen-readers.yml):
   the consent flows under real NVDA (Windows, Chromium) and VoiceOver
   (macOS, WebKit) through Guidepup. Not part of `npm test` or
   `test:browser`, and nothing in ci.yml or release.yml calls it, so
   a failure here is a signal and never a gate. withGuidepup forces one
   worker and headed browsers, since a screen reader is a singleton
   that cannot hear a headless page. Run it with `npm run test:sr --
   --project nvda` (or `voiceover`) after `npx @guidepup/setup setup`
   and a site build; on a desktop it takes over the real screen
   reader, so it is meant for the runner. */
import { devices } from "@playwright/test";
import { withGuidepup } from "@guidepup/playwright";

/* A port no other suite uses: startPreview's suites and the engine
   smoke hold their own. reuseExistingServer is off so a stray server
   on the port fails the run instead of being tested in its place. */
const PORT = 4400;

export default withGuidepup({
  testDir: ".",
  /* .sr.ts, not .spec.ts: vitest collects *.spec.* from site/ as a
     workspace project, and these need the screen reader. */
  testMatch: "*.sr.ts",
  outputDir: "./results",
  /* Screen-reader timing on a shared runner flakes; one retry, and the
     retry's spoken log lands in its own folder beside the first. */
  retries: 1,
  timeout: 3 * 60 * 1000,
  reportSlowTests: null,
  /* On GitHub the github reporter turns each failure, message and
     all, into a check-run annotation: readable without downloading the
     logs or the phrase artifact. */
  reporter: process.env.GITHUB_ACTIONS ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx astro preview --port ${String(PORT)}`,
    cwd: "..",
    url: `http://localhost:${String(PORT)}/`,
    reuseExistingServer: false,
    timeout: 60 * 1000,
  },
  projects: [
    { name: "nvda", use: { ...devices["Desktop Chrome"] } },
    { name: "voiceover", use: { ...devices["Desktop Safari"] } },
  ],
});
