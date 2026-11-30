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

/* The element that really has keyboard focus must carry this name.
   The reader's words alone are not proof: in the fourth trial run the
   reader had spoken the skip link while reading from the top, Tab had
   landed elsewhere (Guidepup's navigateToWebContent clicks the middle
   of the page, which moves where Tab starts), and Enter followed a link
   off the site. Names compare without case (Chromium reports
   text-transform). */
async function focusIs(page: Page, name: RegExp): Promise<boolean> {
  try {
    await expect(page.locator(":focus")).toHaveAccessibleName(name, {
      timeout: 400,
    });

    return true;
  } catch {
    return false;
  }
}

/* Tabs the keyboard focus forward until the focused element carries
   the name, then waits for the reader to speak it: the path a keyboard
   user takes. Keys go through the reader (an OS key press), never
   Playwright's page.keyboard: the fifth trial run showed the readers
   speak no focus change that Playwright's simulated keys cause. */
async function tabUntil(
  page: Page,
  sr: ScreenReaderPlaywright,
  name: RegExp,
  phrase: string,
  max = 12,
): Promise<void> {
  for (let i = 0; i < max; i++) {
    const mark = (await sr.spokenPhraseLog()).length;

    await sr.press("Tab");

    if (await focusIs(page, name)) {
      await heard(sr, [phrase], 1, 15_000, mark);
      return;
    }
  }

  const at = await page
    .locator(":focus")
    .evaluate((el) => el.outerHTML.slice(0, 120))
    .catch(() => "nothing");

  throw new Error(
    `Tab never focused ${String(name)} in ${String(max)} presses; focus is on ${at}`,
  );
}

/* Live regions speak on their own schedule: poll the log (from entry
   `since` on) until the phrase has been spoken at least `times` times. */
async function heard(
  sr: ScreenReaderPlaywright,
  parts: string[],
  times = 1,
  timeoutMs = 15_000,
  since = 0,
): Promise<void> {
  const until = Date.now() + timeoutMs;

  while (Date.now() < until) {
    const log = (await sr.spokenPhraseLog()).slice(since);

    if (countSaid(log, ...parts) >= times) return;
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

  /* Tab starts from the top of the page, as on a fresh load: Guidepup's
     click left the start point mid-page. Focusing the body (briefly
     focusable) moves the start point back to the top. Then
     every step proves the focused element before Enter acts on it. */
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute("tabindex");
  });

  await tabUntil(
    page,
    screenReader,
    /skip to cookie choices/i,
    "skip to cookie choices",
    1,
  );

  await screenReader.press("Enter");
  await expect(page.locator("[data-consent-banner]")).toBeFocused();

  await tabUntil(page, screenReader, /^all cookies$/i, "all cookies");
  await screenReader.press("Enter");
  await expect(page.locator("[data-consent-done]")).toBeVisible();
  await heard(screenReader, ["youve allowed all cookies"]);

  await tabUntil(
    page,
    screenReader,
    /hide cookie message/i,
    "hide cookie message",
  );

  await screenReader.press("Enter");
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
