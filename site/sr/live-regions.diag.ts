/* The VoiceOver live-region diagnostic. Hosted macOS runners left the
   cookies page's saved line unspoken (on the repeat save, and in some
   runs on both) while NVDA spoke it every time; this measures which
   writes VoiceOver drops, on a machine where it can be trusted. It is
   a measurement, not a gate: run it by hand with diag.config.ts, never
   from the nightly workflow.

   Rows: the real cookies page (R) and the real banner (RB), then the
   fixture variants (fixtures/variants.ts), each over SR_TRIALS fresh
   page loads (default 10). A trial drives the reader's own cursor to
   Save and presses it with the reader (the cookies-page flow in
   consent.sr.ts), once or twice, and records per press whether the
   page wrote (so a press that never landed is not counted as a miss),
   whether the line was spoken within SR_HEAR_MS (default 8000), and
   how long it took. Misses are the result, so they never fail a row;
   a row fails only when no trial ran at all.

   Each row writes live-regions.json (every trial) to its results
   folder and appends one line to results/live-regions-summary.txt. */
import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { screenReaderTest as test } from "@guidepup/playwright";
import type { ScreenReaderPlaywright } from "@guidepup/playwright";
import { expect, type Page } from "@playwright/test";
import {
  DONE_LINE,
  FIXTURE_PORT,
  SAVED_LINE,
  VARIANTS,
} from "./fixtures/variants.ts";
import { nextUntil, saveSpokenLog, waitHeard } from "./phrases";

const envNumber = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);

  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const TRIALS = envNumber("SR_TRIALS", 10);
const HEAR_MS = envNumber("SR_HEAR_MS", 8000);
/* A pause after each press's outcome, so the next press does not land
   while the reader is still speaking. */
const GAP_MS = envNumber("SR_GAP_MS", 1000);

const FIXTURE = `http://127.0.0.1:${String(FIXTURE_PORT)}/live-regions/`;

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

interface Row {
  id: string;
  name: string;
  presses: 1 | 2;
  line: string;
  /* Loads the page and leaves the reader's cursor on Save. */
  open: (page: Page, sr: ScreenReaderPlaywright) => Promise<void>;
  /* Something on the page that changes when a press lands. */
  probe: (page: Page) => Promise<string>;
}

interface Press {
  press: number;
  wrote: boolean;
  heard: boolean;
  ms: number | null;
}

interface Trial {
  trial: number;
  presses: Press[];
  error?: string;
}

const savedText = (page: Page): Promise<string> =>
  page
    .locator("[data-consent-saved]")
    .evaluate((n) => JSON.stringify(n.textContent));

const ROWS: Row[] = [
  {
    id: "R",
    name: "the real cookies page",
    presses: 2,
    line: SAVED_LINE,
    open: async (page, sr) => {
      await page.goto("/cookies/", { waitUntil: "load" });
      await expect(page.locator("[data-consent-settings]")).toBeVisible();
      await sr.navigateToWebContent();
      await nextUntil(sr, ["allow additional cookies", "radio"]);
      await sr.act();
      await nextUntil(sr, ["save cookie settings"]);
    },
    probe: savedText,
  },
  {
    id: "RB",
    name: "the real banner: All cookies, then the confirmation",
    presses: 1,
    line: DONE_LINE,
    open: async (page, sr) => {
      /* The banner asks only with no saved choice. */
      await page.goto("/", { waitUntil: "load" });

      await page.evaluate(() => {
        localStorage.clear();
      });

      await page.reload({ waitUntil: "load" });
      await expect(page.locator("[data-consent-banner]")).toBeVisible();
      await sr.navigateToWebContent();
      await sr.act();
      await nextUntil(sr, ["all cookies", "button"]);
    },
    probe: (page) =>
      page
        .locator("[data-consent-done]")
        .evaluate((n) => String((n as HTMLElement).hidden)),
  },
  ...VARIANTS.map((v): Row => ({
    ...v,
    open: async (page, sr) => {
      await page.goto(`${FIXTURE}?v=${v.id}`, { waitUntil: "load" });
      await expect(page.locator("form[data-ready]")).toBeAttached();
      await sr.navigateToWebContent();
      await nextUntil(sr, ["save cookie settings"]);
    },
    probe: (page) =>
      page
        .locator("form[data-variant]")
        .evaluate((n) => n.getAttribute("data-saves") ?? "0"),
  })),
];

async function runTrial(
  row: Row,
  page: Page,
  sr: ScreenReaderPlaywright,
  trial: number,
): Promise<Trial> {
  const presses: Press[] = [];

  try {
    await row.open(page, sr);

    for (let press = 1; press <= row.presses; press++) {
      const before = await row.probe(page);
      const since = (await sr.spokenPhraseLog()).length;
      const start = Date.now();

      await sr.act();

      const wrote = await expect
        .poll(() => row.probe(page), { timeout: 2000 })
        .not.toBe(before)
        .then(
          () => true,
          () => false,
        );

      const heard = await waitHeard(sr, [row.line], {
        since,
        timeoutMs: HEAR_MS,
      });

      presses.push({
        press,
        wrote,
        heard,
        ms: heard ? Date.now() - start : null,
      });

      await sleep(GAP_MS);
    }

    return { trial, presses };
  } catch (err) {
    return { trial, presses, error: String(err) };
  }
}

function summarize(row: Row, trials: Trial[]): string {
  const cells: string[] = [];

  for (let press = 1; press <= row.presses; press++) {
    const ps = trials.flatMap((t) =>
      t.presses.filter((p) => p.press === press),
    );

    const wrote = ps.filter((p) => p.wrote);
    const heard = wrote.filter((p) => p.heard);

    const ms = heard.map((p) => p.ms ?? 0).sort((a, b) => a - b);

    const median = ms.length
      ? `${String(ms[Math.floor(ms.length / 2)])} ms`
      : "-";

    cells.push(
      `press ${String(press)}: heard ${String(heard.length)}/${String(wrote.length)} written (of ${String(ps.length)} pressed), median ${median}`,
    );
  }

  const errors = trials.filter((t) => t.error).length;

  return `${row.id.padEnd(3)} ${row.name}\n    ${cells.join("\n    ")}\n    errors: ${String(errors)}/${String(trials.length)} trials\n`;
}

test.afterEach(async ({ screenReader }, testInfo) => {
  await saveSpokenLog(screenReader, testInfo);
});

for (const row of ROWS) {
  test(`${row.id}: ${row.name}`, async ({ page, screenReader }, testInfo) => {
    const trials: Trial[] = [];

    for (let trial = 1; trial <= TRIALS; trial++) {
      trials.push(await runTrial(row, page, screenReader, trial));
    }

    await writeFile(
      testInfo.outputPath("live-regions.json"),
      `${JSON.stringify({ row: row.id, name: row.name, trials }, null, 2)}\n`,
    );

    const line = summarize(row, trials);

    console.log(line);

    await appendFile(
      join(testInfo.project.outputDir, "live-regions-summary.txt"),
      line,
    );

    expect(
      trials.some((t) => !t.error),
      `every trial of ${row.id} errored; see live-regions.json`,
    ).toBe(true);
  });
}
