/* Where a local Chrome lives. Plain .mjs (types in find-chrome.d.mts)
   so a consumer's Node scripts can import it from node_modules, which
   Node will not do for TypeScript; browser-server.ts re-exports it for
   the suites. A new install path lands here once. */
import { existsSync } from "node:fs";
import process from "node:process";

const CHROME_CANDIDATES = [
  /* CHROME_PATH wins when set, for environments this list cannot know. */
  process.env.CHROME_PATH ?? "",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  `${process.env.LOCALAPPDATA ?? ""}/Google/Chrome/Application/chrome.exe`,
  /* ubuntu-latest CI runners ship Chrome here. */
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  /* macOS */
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

/** Absolute path to a local Chrome; throws naming every path checked. */
export function findChrome() {
  const chrome = CHROME_CANDIDATES.find((p) => p && existsSync(p));

  if (chrome == null || chrome === "") {
    throw new Error(
      `Chrome not found; checked: ${CHROME_CANDIDATES.filter(Boolean).join(", ")}`,
    );
  }

  return chrome;
}
