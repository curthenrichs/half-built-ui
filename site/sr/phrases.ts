/* What a screen reader said, for the specs in this folder. Wording
   differs between reader versions, so phrases match loosely: case,
   punctuation and apostrophes are ignored and a substring is enough. */
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import type { ScreenReaderPlaywright } from "@guidepup/playwright";
import type { TestInfo } from "@playwright/test";

const run = promisify(execFile);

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

/* One reading of VoiceOver's last phrase, straight from VoiceOver.
   Guidepup's own log cannot hear a live region that speaks late: its
   default capture looks once, just after a command, and adds nothing
   between commands. (NVDA's log is fed by a live socket.) */
export const voiceOverPhrase = async (): Promise<string> => {
  const { stdout } = await run(
    "osascript",
    ["-e", 'tell application "VoiceOver" to return content of last phrase'],
    { timeout: 3000 },
  );

  return stdout.trim();
};

export interface Heard {
  heard: boolean;
  /* Every change of phrase, with ms since listening began. */
  timeline: { ms: number; phrase: string }[];
  reads: number;
  readErrors: number;
}

/* Reads phrases until one says every part, or the timeout. The same
   words twice in a row look like one phrase, so the caller first makes
   sure the last phrase is something else. */
export async function listen(
  read: () => Promise<string>,
  parts: string[],
  timeoutMs: number,
): Promise<Heard> {
  const start = Date.now();
  const out: Heard = { heard: false, timeline: [], reads: 0, readErrors: 0 };

  while (Date.now() - start < timeoutMs) {
    try {
      const phrase = await read();

      out.reads += 1;

      if (phrase !== out.timeline.at(-1)?.phrase) {
        out.timeline.push({ ms: Date.now() - start, phrase });
      }

      if (says(phrase, ...parts)) return { ...out, heard: true };
    } catch {
      out.readErrors += 1;
    }

    await new Promise((r) => setTimeout(r, 50));
  }

  return out;
}

export interface PressHeard extends Heard {
  /* False when the phrase was already the last one spoken before the
     press, so hearing it would prove nothing. */
  armed: boolean;
  ms: number | null;
}

/* Presses what the reader is on and listens for the phrase. On macOS
   VoiceOver's phrase is read live; elsewhere the log is counted from
   where it stood before the press. */
export async function pressAndHear(
  sr: ScreenReaderPlaywright,
  parts: string[],
  timeoutMs = 15_000,
): Promise<PressHeard> {
  if (process.platform !== "darwin") {
    const since = (await sr.spokenPhraseLog()).length;
    const start = Date.now();

    await sr.act();

    const heard = await waitHeard(sr, parts, { since, timeoutMs });

    return {
      armed: true,
      heard,
      ms: heard ? Date.now() - start : null,
      timeline: [],
      reads: 0,
      readErrors: 0,
    };
  }

  /* A repeat of the same words shows as no change, so step off and
     back first: the last phrase is then the button again. */
  if (says(await voiceOverPhrase(), ...parts)) {
    await sr.previous();
    await sr.next();
  }

  const armed = !says(await voiceOverPhrase(), ...parts);
  const start = Date.now();

  await sr.act({ capture: false });

  const result = await listen(voiceOverPhrase, parts, timeoutMs);

  return { ...result, armed, ms: result.heard ? Date.now() - start : null };
}

/* pressAndHear that fails the test on a miss. */
export async function expectHeardOnPress(
  sr: ScreenReaderPlaywright,
  parts: string[],
): Promise<void> {
  const r = await pressAndHear(sr, parts);

  if (!r.armed || !r.heard) {
    throw new Error(
      `"${parts.join(" + ")}" was not spoken after the press: ${JSON.stringify(r)}`,
    );
  }
}

/* The app in front: names a runner dialog that has taken the reader. */
export async function frontmostApp(): Promise<string> {
  if (process.platform !== "darwin") return "";

  try {
    return (
      (await run("lsappinfo", ["front"], { timeout: 3000 })).stdout.trim() +
      " " +
      (
        await run(
          "sh",
          ["-c", 'lsappinfo info -only name "$(lsappinfo front)"'],
          {
            timeout: 3000,
          },
        )
      ).stdout.trim()
    );
  } catch (err) {
    return String(err);
  }
}

/* Fails unless the reader has spoken the phrase, or speaks it within
   the timeout, without moving it. Guidepup reads once just after its
   command, so a late phrase needs the wait. A failure names what was
   heard and the app in front. */
export async function expectStartsOn(
  sr: ScreenReaderPlaywright,
  parts: string[],
  timeoutMs = 5000,
): Promise<void> {
  const first = await sr.lastSpokenPhrase();

  if (says(first, ...parts)) return;

  const read =
    process.platform === "darwin"
      ? voiceOverPhrase
      : () => sr.lastSpokenPhrase();

  const r = await listen(read, parts, timeoutMs);

  if (!r.heard) {
    throw new Error(
      `the reader did not start on "${parts.join(" + ")}"; first heard: "${first}"; then: ${JSON.stringify(r)} [front: ${await frontmostApp()}]`,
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
