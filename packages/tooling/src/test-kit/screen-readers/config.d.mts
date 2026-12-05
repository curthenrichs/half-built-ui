/* Types for config.mjs. */
import type { PlaywrightTestConfig } from "@playwright/test";

export interface ScreenReaderConfigOptions {
  /* The preview server's port; pick one no other suite uses. */
  port: number;
  /* Where the preview command runs. Default "..", the parent of the
     folder holding the config. */
  cwd?: string;
  /* Default `npx astro preview --port <port>`. */
  command?: string;
  /* Default ".". */
  testDir?: string;
  /* Default "*.sr.ts". */
  testMatch?: string;
  /* Default "./results"; each test's spoken log lands here. */
  outputDir?: string;
}

export function defineScreenReaderConfig(
  options: ScreenReaderConfigOptions,
): PlaywrightTestConfig;
