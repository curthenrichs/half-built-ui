/* The consent flows as a screen reader hears them. Each test drives
   the reader's own cursor (next and act: NVDA's browse mode, VoiceOver's
   VO keys), never Playwright clicks, and asserts on the phrases the
   reader spoke (matched loosely, see phrases.ts). Every test writes
   its whole spoken-phrase log to its results folder, pass or fail, for
   the workflow's artifact.

   Playwright gives each test a fresh browser context, so storage is
   empty and the banner asks. */
import { screenReaderTest as test } from "@guidepup/playwright";
import { expect } from "@playwright/test";
import { heard, nextUntil, saveSpokenLog, says } from "./phrases";

test.afterEach(async ({ screenReader }, testInfo) => {
  await saveSpokenLog(screenReader, testInfo);
});

test("consent banner: skip link, All cookies, confirmation, Hide", async ({
  page,
  screenReader,
}) => {
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator("[data-consent-banner]")).toBeVisible();
  await screenReader.navigateToWebContent();

  /* The reader's own cursor, as the cookies-page test drives it. The
     sixth trial run tried Tab instead: the cookie skip link is the first
     focusable element, yet the first Tab landed on the second in NVDA
     and the third in VoiceOver, because each reader moves the Tab start
     point its own way. act() presses what the reader is on, so it never
     follows a link the reader did not speak. The reader starts on the
     skip link, so it is the first thing a reader user hears. */
  expect(
    says(await screenReader.lastSpokenPhrase(), "skip to cookie choices"),
  ).toBe(true);

  await screenReader.act();
  await expect(page.locator("[data-consent-banner]")).toBeFocused();

  await nextUntil(screenReader, ["all cookies", "button"]);
  await screenReader.act();
  await expect(page.locator("[data-consent-done]")).toBeVisible();
  await heard(screenReader, ["youve allowed all cookies"]);

  await nextUntil(screenReader, ["hide cookie message"]);
  await screenReader.act();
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
