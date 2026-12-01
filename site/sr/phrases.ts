/* What a screen reader said, for the specs in this folder. Wording
   differs between reader versions, so phrases match loosely: case,
   punctuation and apostrophes are ignored and a substring is enough. */
import { writeFile } from "node:fs/promises";
import type { ScreenReaderPlaywright } from "@guidepup/playwright";
import type { TestInfo } from "@playwright/test";

/* "You’ve allowed all cookies." and "youve, allowed all cookies" both
   become "youve allowed all cookies". */
export function normalize(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const says = (phrase: string, ...parts: string[]): boolean =>
  parts.every((part) => normalize(phrase).includes(normalize(part)));

export const countSaid = (log: string[], ...parts: string[]): number =>
  log.filter((phrase) => says(phrase, ...parts)).length;

/* Steps the reader's cursor forward until it speaks every part, or
   fails naming what it heard last. */
export async function nextUntil(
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

/* Live regions speak on their own schedule: poll the log until the
   phrase has been spoken at least `times` times, counting only the
   phrases after index `since`. Resolves true when it was, false at the
   timeout, so a caller can count misses instead of failing on the
   first. */
export async function waitHeard(
  sr: ScreenReaderPlaywright,
  parts: string[],
  { times = 1, timeoutMs = 15_000, since = 0 } = {},
): Promise<boolean> {
  const until = Date.now() + timeoutMs;

  while (Date.now() < until) {
    const log = await sr.spokenPhraseLog();

    if (countSaid(log.slice(since), ...parts) >= times) return true;
    await new Promise((r) => setTimeout(r, 250));
  }

  return false;
}

/* waitHeard that fails the test on a miss. */
export async function heard(
  sr: ScreenReaderPlaywright,
  parts: string[],
  times = 1,
  timeoutMs = 15_000,
): Promise<void> {
  if (!(await waitHeard(sr, parts, { times, timeoutMs }))) {
    throw new Error(
      `"${parts.join(" + ")}" was not spoken ${String(times)} time(s) in ${String(timeoutMs)} ms`,
    );
  }
}

/* Every test writes its whole spoken-phrase log to its results folder,
   pass or fail, for the workflow's artifact. Call from afterEach. */
export async function saveSpokenLog(
  sr: ScreenReaderPlaywright,
  testInfo: TestInfo,
): Promise<void> {
  const log = await sr.spokenPhraseLog().catch(() => []);

  await writeFile(
    testInfo.outputPath("spoken-phrases.json"),
    `${JSON.stringify(log, null, 2)}\n`,
  );
}
