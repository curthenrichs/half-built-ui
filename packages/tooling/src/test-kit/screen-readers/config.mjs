/* The Playwright config for a consumer's screen-reader runs: the
   consent flows under real NVDA (Windows, Chromium) and VoiceOver
   (macOS, WebKit) through Guidepup. withGuidepup forces one worker and
   headed browsers, since a screen reader is a singleton that cannot
   hear a headless page. On a desktop a run takes over the real screen
   reader, so it is meant for a CI runner readied by runner-setup.mjs.

   Relative paths (testDir, outputDir, cwd) resolve from the folder of
   the config file that calls this, as Playwright resolves them. */
import process from "node:process";
import { devices } from "@playwright/test";
import { withGuidepup } from "@guidepup/playwright";

export function defineScreenReaderConfig({
  port,
  cwd = "..",
  command = `npx astro preview --port ${String(port)}`,
  testDir = ".",
  testMatch = "*.sr.ts",
  outputDir = "./results",
}) {
  return withGuidepup({
    testDir,
    /* .sr.ts by default, not .spec.ts, so a vitest workspace that
       collects *.spec.* never picks up a test that needs the reader. */
    testMatch,
    outputDir,
    /* Screen-reader timing on a shared runner flakes; one retry, and
       the retry's spoken log lands in its own folder beside the first. */
    retries: 1,
    timeout: 3 * 60 * 1000,
    reportSlowTests: null,
    /* On GitHub the github reporter turns each failure, message and
       all, into a check-run annotation: readable without downloading
       the logs or the phrase artifact. */
    reporter: process.env.GITHUB_ACTIONS ? [["list"], ["github"]] : [["list"]],
    use: {
      baseURL: `http://localhost:${String(port)}`,
      trace: "retain-on-failure",
    },
    /* reuseExistingServer is off so a stray server on the port fails
       the run instead of being tested in its place. */
    webServer: {
      command,
      cwd,
      url: `http://localhost:${String(port)}/`,
      reuseExistingServer: false,
      timeout: 60 * 1000,
    },
    projects: [
      { name: "nvda", use: { ...devices["Desktop Chrome"] } },
      { name: "voiceover", use: { ...devices["Desktop Safari"] } },
    ],
  });
}
