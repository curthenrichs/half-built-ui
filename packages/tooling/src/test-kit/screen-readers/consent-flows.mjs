/* The consent flows as a screen reader hears them, for any site that
   mounts @half-built/astro's ConsentBanner and ConsentSettings. Call
   consentFlows() from a spec file the screen-reader config collects.
   Each test drives the reader's own cursor (next and act: NVDA's
   browse mode, VoiceOver's VO keys), never Playwright clicks, and
   asserts on the phrases the reader spoke (matched loosely, see
   phrases.mjs). Every test writes its whole spoken-phrase log to its
   results folder, pass or fail, for the workflow's artifact.

   Playwright gives each test a fresh browser context, so storage is
   empty and the banner asks.

   bannerPath takes one page or a list; the banner test runs once per
   page. Include a quiet page, one where nothing else reacts to a
   consent change: a page whose embeds rewrite themselves on the choice
   makes NVDA refresh and read the focus, which once hid a confirmation
   NVDA never spoke anywhere else (screen-reader runs, 2026-12-08). */
import { screenReaderTest as test } from "@guidepup/playwright";
import { expect } from "@playwright/test";
import {
  expectHeardOnPress,
  expectStartsOn,
  nextUntil,
  saveSpokenLog,
} from "./phrases.mjs";

/* The components' default copy. A site that passes its own labels to
   ConsentBanner or ConsentSettings passes the same ones here. */
export const CONSENT_COPY = {
  skipLabel: "Skip to cookie choices",
  allLabel: "All cookies",
  allDone: "You've allowed all cookies.",
  hideLabel: "Hide cookie message",
  onLabel: "Allow additional cookies",
  saveLabel: "Save cookie settings",
  savedLine: "Your cookie settings were saved.",
};

export function consentFlows({
  bannerPath = "/",
  cookiesPath = "/cookies/",
  copy = {},
} = {}) {
  const c = { ...CONSENT_COPY, ...copy };
  const bannerPaths = [bannerPath].flat();

  test.afterEach(async ({ screenReader }, testInfo) => {
    await saveSpokenLog(screenReader, testInfo);
  });

  for (const path of bannerPaths) {
    test(`consent banner on ${path}: skip link, All cookies, confirmation, Hide`, async ({
      page,
      screenReader,
    }) => {
      await page.goto(path, { waitUntil: "load" });
      await expect(page.locator("[data-consent-banner]")).toBeVisible();
      await screenReader.navigateToWebContent();

      /* The reader's own cursor, as the cookies-page test drives it.
       Tab was tried in the ui's trial runs: the cookie skip link is
       the first focusable element, yet the first Tab landed on the
       second in NVDA and the third in VoiceOver, because each reader
       moves the Tab start point its own way. act() presses what the
       reader is on, so it never follows a link the reader did not
       speak. The reader starts on the skip link, so it is the first
       thing a reader user hears. */
      await expectStartsOn(screenReader, [c.skipLabel]);

      await screenReader.act();
      await expect(page.locator("[data-consent-banner]")).toBeFocused();

      await nextUntil(screenReader, [c.allLabel, "button"]);
      await expectHeardOnPress(screenReader, [c.allDone]);
      await expect(page.locator("[data-consent-done]")).toBeVisible();

      await nextUntil(screenReader, [c.hideLabel]);
      await screenReader.act();
      await expect(page.locator("[data-consent-banner]")).toBeHidden();
    });
  }

  test("cookies page: the saved line is spoken on every save", async ({
    page,
    screenReader,
  }) => {
    await page.goto(cookiesPath, { waitUntil: "load" });
    await expect(page.locator("[data-consent-settings]")).toBeVisible();
    await screenReader.navigateToWebContent();

    await nextUntil(screenReader, [c.onLabel, "radio"]);
    await screenReader.act();
    await expect(page.locator('input[value="all"]')).toBeChecked();

    await nextUntil(screenReader, [c.saveLabel]);
    await expectHeardOnPress(screenReader, [c.savedLine]);

    /* The cursor is still on Save: a second save must speak again. */
    await expectHeardOnPress(screenReader, [c.savedLine]);
  });
}
