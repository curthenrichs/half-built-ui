/* The consent flows as a screen reader hears them. Each test drives
   the reader's own cursor (next and act: NVDA's browse mode, VoiceOver's
   VO keys), never Playwright clicks, and asserts on the phrases the
   reader spoke. Wording differs between reader versions, so phrases
   match loosely: case, punctuation and apostrophes are ignored and a
   substring is enough. Every test writes its whole spoken-phrase log
   to its results folder, pass or fail, for the workflow's artifact.

   Playwright gives each test a fresh browser context, so storage is
   empty and the banner asks. */
import { writeFile } from "node:fs/promises";
import { screenReaderTest as test } from "@guidepup/playwright";
import type { ScreenReaderPlaywright } from "@guidepup/playwright";
import { expect, type Page } from "@playwright/test";

/* "You’ve allowed all cookies." and "youve, allowed all cookies" both
   become "youve allowed all cookies". */
function normalize(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const says = (phrase: string, ...parts: string[]): boolean =>
  parts.every((part) => normalize(phrase).includes(normalize(part)));

const countSaid = (log: string[], ...parts: string[]): number =>
  log.filter((phrase) => says(phrase, ...parts)).length;

/* Steps the reader's cursor forward until it speaks every part, or
   fails naming what it heard last. */
async function nextUntil(
  sr: ScreenReaderPlaywright,
  parts: string[],
  max = 40,
): Promise<void> {
  for (let i = 0; i < max; i++) {
    await sr.next();
    if (says(await sr.lastSpokenPhrase(), ...parts)) return;
  }

  throw new Error(
    `never heard "${parts.join(" + ")}" in ${String(max)} steps; last: "${await sr.lastSpokenPhrase()}"`,
  );
}

/* Tabs the keyboard focus forward until the reader speaks every part:
   the path a keyboard user takes, and it keeps the reader on the page
   (its own cursor wandered off it in a trial run). */
async function tabUntil(
  page: Page,
  sr: ScreenReaderPlaywright,
  parts: string[],
  max = 12,
): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    await new Promise((r) => setTimeout(r, 400));
    if (says(await sr.lastSpokenPhrase(), ...parts)) return;
  }

  throw new Error(
    `Tab never reached "${parts.join(" + ")}" in ${String(max)} presses; last: "${await sr.lastSpokenPhrase()}"`,
  );
}

/* Live regions speak on their own schedule: poll the log until the
   phrase has been spoken at least `times` times. */
async function heard(
  sr: ScreenReaderPlaywright,
  parts: string[],
  times = 1,
  timeoutMs = 15_000,
): Promise<void> {
  const until = Date.now() + timeoutMs;

  while (Date.now() < until) {
    if (countSaid(await sr.spokenPhraseLog(), ...parts) >= times) return;
    await new Promise((r) => setTimeout(r, 250));
  }

  throw new Error(
    `"${parts.join(" + ")}" was not spoken ${String(times)} time(s) in ${String(timeoutMs)} ms`,
  );
}

test.afterEach(async ({ screenReader }, testInfo) => {
  const log = await screenReader.spokenPhraseLog().catch(() => []);

  await writeFile(
    testInfo.outputPath("spoken-phrases.json"),
    `${JSON.stringify(log, null, 2)}\n`,
  );
});

test("consent banner: skip link, All cookies, confirmation, Hide", async ({
  page,
  screenReader,
}) => {
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator("[data-consent-banner]")).toBeVisible();
  await screenReader.navigateToWebContent();

  /* The skip link is the page's first focusable element, so a keyboard
     user reaches it with Tab; the reader's own cursor may start below
     it (the first trial began past it). */
  await page.keyboard.press("Tab");
  await heard(screenReader, ["skip to cookie choices"]);
  await page.keyboard.press("Enter");

  await tabUntil(page, screenReader, ["all cookies"]);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-consent-done]")).toBeVisible();
  await heard(screenReader, ["youve allowed all cookies"]);

  await tabUntil(page, screenReader, ["hide cookie message"]);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-consent-banner]")).toBeHidden();
});

test("cookies page: the saved line is spoken on every save", async ({
  page,
  screenReader,
}) => {
  await page.goto("/cookies/", { waitUntil: "load" });
  await expect(page.locator("[data-consent-settings]")).toBeVisible();
  await screenReader.navigateToWebContent();

  await nextUntil(screenReader, ["allow additional cookies", "radio"]);
  await screenReader.act();
  await expect(page.locator('input[value="all"]')).toBeChecked();

  await nextUntil(screenReader, ["save cookie settings"]);
  await screenReader.act();
  await heard(screenReader, ["your cookie settings were saved"], 1);

  /* The cursor is still on Save: a second save must speak again. */
  await screenReader.act();
  await heard(screenReader, ["your cookie settings were saved"], 2);
});
