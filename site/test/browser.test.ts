/* Browser suite (Task 7): axe against the built dist in both themes,
   plus the three DOM-contract smokes from Task 5's palette editor and
   Task 4's toc (jsdom cannot see real CSS cascade, so the "does the
   page actually repaint" and "is this WCAG AA clean" questions need a
   real browser). Gated behind BROWSER_TESTS=1 so plain `npm test`
   never needs Chrome or a built site: describe.skipIf still calls the
   suite factory to register the (skipped) tests, but a skipped suite
   runs neither its hooks nor its bodies, so beforeAll never launches a
   server or a browser. Run with `npm run test:browser` (its config sets the flag)
   after `npm run build:site` at the repo root: the root script
   delegates to this workspace (`npm run test:browser --workspace site`)
   rather than pointing vitest at this file directly, because
   startPreview (test-kit/browser-server.ts) spawns `npx astro preview`
   with no explicit cwd, and an npm workspace child process is the only
   thing that puts that cwd at site/ (where astro.config.mjs and dist
   live) instead of the monorepo root. */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Browser, HTTPRequest, HTTPResponse, Page } from "puppeteer-core";
import { AxePuppeteer } from "@axe-core/puppeteer";
import { contrastRatio, RAMP_ORDER } from "@half-built/tooling/palette";
import type { RunOptions } from "axe-core";
import {
  startPreview,
  stopPreview,
  launchChrome,
  warmUp,
  desktopPage,
  phonePage,
  stopMotion,
} from "@half-built/tooling/test-kit/browser-server.ts";
import { SECTIONS, SECTION_TOC } from "../src/data/sections";
import { SITE_NAME } from "../src/data/site";
import { THEME_STORAGE_KEY } from "../src/lib/theme-key";
import { PALETTE_STORAGE_KEY } from "../src/lib/palette-key";
import { CONSENT_STORAGE_KEY } from "../src/lib/consent-key";
import { CODE_THEME_STORAGE_KEY } from "../src/lib/code-theme-key";
import { ECOSYSTEM_CACHE_KEY } from "@half-built/astro/scripts/ecosystem.ts";
import { ICON_NAMES } from "@half-built/astro/scripts/core/icons.ts";

const enabled = process.env.BROWSER_TESTS === "1";

/* The demo's consent record (site/src/lib/consent-key.ts) and an
   answered "essential" value for it. */
const CONSENT_KEY = CONSENT_STORAGE_KEY;

/* Every Google host a YouTube embed could reach, and a 1x1 PNG to
   answer the thumbnail stubs with. */
const GOOGLE_HOST =
  /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com)$/;

const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const ANSWERED_ESSENTIAL = JSON.stringify({
  choice: "essential",
  version: 1,
  date: "2026-11-28T00:00:00.000Z",
});

/* HB_PORT_OFFSET shifts every suite's fixed port so a second run
   (another worktree, another session) can share the machine. */
const PORT = Number(process.env.HB_PORT_OFFSET ?? 0) + 4327;
const ORIGIN = `http://localhost:${PORT}`;

/* The token sheet's accent-1 chip (the Palette table in index.astro's
   CSS-primitives section): a real rendered element that the palette
   editor must actually repaint, not just the custom property it sets.
   The attribute selector matches the literal string the Palette
   component emits for a token entry, so it is exact. */
const ACCENT_1_CHIP = '.palette-chip[style="background-color:var(--accent-1)"]';

/* WCAG 2.2 A and AA, which is the blog's stated target. The 2.2 tags
   add target size (2.5.8); the other new 2.2 criteria are not
   automatable and were checked by hand when the move to 2.2 landed. Best-practice rules are left out so a failure
   here always maps to a success criterion. */
const RUN: RunOptions = {
  runOnly: {
    type: "tag",
    values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"],
  },
  resultTypes: ["violations"],
};

interface Violation {
  id: string;
  impact: string | null | undefined;
  help: string;
  helpUrl: string;
  targets: string[];
}

async function runAxe(page: Page): Promise<Violation[]> {
  const results = await new AxePuppeteer(page).options(RUN).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    helpUrl: v.helpUrl,
    /* First few offenders by selector: enough to find them, short
       enough that a page-wide miss does not print every node. */
    targets: v.nodes.slice(0, 5).map((n) => n.target.map(String).join(" ")),
  }));
}

function report(theme: string, violations: Violation[]): string {
  const lines = violations.map(
    (v) =>
      `  ${v.id} [${v.impact ?? "?"}] ${v.help}\n    ${v.helpUrl}\n${v.targets.map((t) => `    - ${t}`).join("\n")}`,
  );

  return `/ (${theme}) axe violations:\n${lines.join("\n")}`;
}

describe.skipIf(!enabled)("browser suite", () => {
  let browser: Browser | undefined;
  let server: ChildProcess | undefined;
  let page: Page | undefined;

  beforeAll(async () => {
    server = await startPreview(PORT, "/");
    browser = await launchChrome();
    await warmUp(browser, `${ORIGIN}/`);
  }, 90_000);

  afterAll(async () => {
    try {
      await browser?.close();
    } finally {
      stopPreview(server);
    }
  });

  afterEach(async () => {
    await page?.close();
    page = undefined;
  });

  type EcosystemMode = "fixture" | "abort";

  const ECOSYSTEM_FIXTURE = readFileSync(
    new URL("./fixtures/ecosystem.json", import.meta.url),
    "utf-8",
  );

  /* Aborted ecosystem requests on the current page, for the fallback
     test to wait out the island's retries by count, not by clock. */
  let ecosystemAborts = 0;
  let onEcosystemAbort: (() => void) | undefined;

  /* Resolves once the page has aborted n ecosystem requests; the timer
     only bounds a hang, it is not a wait for time to pass. */
  function ecosystemAborted(n: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        onEcosystemAbort = undefined;

        reject(
          new Error(
            `only ${String(ecosystemAborts)} of ${String(n)} ecosystem requests arrived`,
          ),
        );
      }, 10_000);

      const check = (): void => {
        if (ecosystemAborts < n) return;
        clearTimeout(timer);
        onEcosystemAbort = undefined;
        resolve();
      };

      onEcosystemAbort = check;
      check();
    });
  }

  /* One handler per page: two handlers on one request throw "already
     handled", so a test picks the mode through open() rather than
     adding its own. A test that needs to intercept something else on
     the same page (the cold-load palette test blocks /_astro/
     scripts) passes `extra`: it runs for every non-ecosystem request
     and returns true once it has itself aborted or responded, so this
     handler's own `req.continue()` is skipped rather than double-
     handling the request. */
  async function routeEcosystem(
    p: Page,
    mode: EcosystemMode,
    extra?: (req: HTTPRequest) => boolean,
    consent: "answered" | "unanswered" = "answered",
  ): Promise<void> {
    ecosystemAborts = 0;

    /* Every page opens through here, after any storage clear, so this
       is where the consent question gets answered for the tests that
       are not about it: an open banner would shift the tab order and
       cover the bottom of the viewport. The consent tests pass
       "unanswered". */
    if (consent === "answered") {
      await p.evaluateOnNewDocument(
        (key: string, value: string) => {
          try {
            if (localStorage.getItem(key) === null) {
              localStorage.setItem(key, value);
            }
          } catch {
            /* storage unavailable; the banner shows, nothing to seed */
          }
        },
        CONSENT_KEY,
        ANSWERED_ESSENTIAL,
      );
    }

    await p.setRequestInterception(true);

    p.on("request", (req) => {
      if (!req.url().includes("ecosystem.json")) {
        if (extra?.(req)) return;
        void req.continue();
        return;
      }

      if (mode === "abort") {
        ecosystemAborts++;
        onEcosystemAbort?.();
        void req.abort();
        return;
      }

      void req.respond({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: ECOSYSTEM_FIXTURE,
      });
    });
  }

  /* Every page a test opens goes through here before its first goto:
     no test inherits another's persisted palette, theme, or cached
     ecosystem document, and the ecosystem endpoint is answered from
     the fixture (or aborted), never fetched live. The clear must run
     BEFORE the page's scripts, because the editor applies a stored
     palette at mount; a post-goto clear would leave the prior test's
     palette painted and only the storage empty. */
  async function isolate(
    p: Page,
    mode: EcosystemMode = "fixture",
    extra?: (req: HTTPRequest) => boolean,
  ): Promise<void> {
    await p.evaluateOnNewDocument(() => {
      try {
        localStorage.clear();
      } catch {
        /* storage unavailable; nothing persisted to clear */
      }
    });

    await routeEcosystem(p, mode, extra);
  }

  /* A navigation inside a test loads a fresh document, which drops the
     style open() added, so the motion stop goes back on after it. */
  async function stillGoto(
    p: Page,
    path: string,
  ): Promise<HTTPResponse | null> {
    const res = await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });
    await stopMotion(p);
    return res;
  }

  /* networkidle0, not domcontentloaded: the toc, theme toggle, and
     palette editor all mount from a module script with no DOM marker
     to wait on. */
  async function open(
    options: { ecosystem?: EcosystemMode; animate?: boolean } = {},
  ): Promise<Page> {
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const p = await desktopPage(browser);
    page = p;

    await isolate(p, options.ecosystem ?? "fixture");
    await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    /* Colors must be settled when axe reads them: a theme flip mid
       transition can interpolate a color past its passing endpoint.
       A test about motion itself opts out with animate. */
    if (!options.animate) await stopMotion(p);

    return p;
  }

  /* A phone-width page with the popout demo's first trigger centered.
     Animations are off for the same settled-paint reason as open(): the
     sheet's entrance (popout-rise, popout.css) slides up from
     translateY(100%) over 150ms, and an unforced read lands
     mid-animation. */
  async function openPhone(
    options: { ecosystem?: EcosystemMode } = {},
  ): Promise<Page> {
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const p = await phonePage(browser);
    page = p;

    await isolate(p, options.ecosystem ?? "fixture");
    await stillGoto(p, "/");

    await p.$eval("#demo-popout-1", (t) => {
      t.scrollIntoView({ block: "center", behavior: "instant" });
    });

    return p;
  }

  async function settleFrames(p: Page): Promise<void> {
    await p.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
  }

  async function popoutOpen(p: Page): Promise<boolean> {
    return p.$eval("dialog.popout", (s) => s.open);
  }

  async function activeId(p: Page): Promise<string> {
    return p.evaluate(() => document.activeElement?.id ?? "");
  }

  /* The page ground as painted now. A "both themes" test records it on
     each pass and asserts the passes differ, so a theme switch that
     silently did nothing cannot let one theme be checked twice. */
  async function surfaceColor(p: Page): Promise<string> {
    return p.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--surface)";
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
  }

  /* The test kit's own promise, checked here because this is where a
     real Chrome runs: a consumer's WebGL feature gets a context even on
     a runner with no GPU. Chrome 159 dropped the automatic software
     fallback, and only the blog's player suite noticed. */
  it("launchChrome gives a page a WebGL context, GPU or not", async () => {
    if (!browser) throw new Error("no browser (beforeAll failed)");
    page = await desktopPage(browser);

    const made = await page.evaluate(
      () => document.createElement("canvas").getContext("webgl") !== null,
    );

    expect(made).toBe(true);
  });

  /* Typed only once the island has claimed the form: before that the
     browser's own email check blocks the submit and the line stays
     empty, a race CI lost once the script's chunk moved. */
  it("the Subscribe demo shows its overridden invalid line", async () => {
    const p = await open();
    await p.waitForSelector("#components form[data-island-subscribe]");
    await p.type("#components .subscribe-email", "not-an-email");
    await p.click("#components .subscribe-submit");

    const text = await p.$eval(
      "#components .subscribe-status",
      (el) => el.textContent,
    );

    expect(text).toBe("Sample override. That address will not do.");
  });

  it("the Meter demos expose clamped values and paint the fill to that share", async () => {
    const p = await open();

    const meters = await p.$$eval("#components [role='meter']", (els) =>
      els.map((el) => ({
        label: el.getAttribute("aria-label"),
        now: el.getAttribute("aria-valuenow"),
        max: el.getAttribute("aria-valuemax"),
        text: el.getAttribute("aria-valuetext"),
        inner: el.clientWidth,
        fill:
          el.querySelector(".meter-fill")?.getBoundingClientRect().width ?? -1,
      })),
    );

    const byLabel = (name: string) => {
      const found = meters.find((m) => m.label === name);

      if (!found) {
        throw new Error(`no meter labelled ${name}`);
      }

      return found;
    };

    const three = byLabel("Sample progress");
    const over = byLabel("Sample overshoot");
    const empty = byLabel("Sample empty total");
    const missing = byLabel("Sample missing value");

    expect(three).toMatchObject({
      label: "Sample progress",
      now: "3",
      max: "10",
      text: "3 of 10",
    });

    expect(three.fill / three.inner).toBeGreaterThan(0.29);
    expect(three.fill / three.inner).toBeLessThan(0.31);
    expect(over).toMatchObject({ now: "10", text: "Over the top" });
    expect(over.fill).toBeCloseTo(over.inner, 0);
    expect(empty).toMatchObject({ now: "0", max: "0" });
    expect(empty.fill).toBe(0);
    expect(missing).toMatchObject({ now: "0", max: "10", text: "0 of 10" });
    expect(missing.fill).toBe(0);
  });

  it("a Meter with segments={0} draws no ticks, and the segmented ones keep theirs", async () => {
    const p = await open();

    const ticks = await p.$$eval("#components [role='meter']", (els) =>
      Object.fromEntries(
        els.map((el) => [
          el.getAttribute("aria-label") ?? "",
          getComputedStyle(el, "::after").backgroundImage !== "none" &&
            getComputedStyle(el, "::after").content !== "none",
        ]),
      ),
    );

    expect(ticks).toMatchObject({
      "Sample progress": true,
      "Sample smooth": false,
    });
  });

  it("keeps the Meter fill visible in forced colors", async () => {
    const p = await open();

    /* Puppeteer's emulateMediaFeatures rejects forced-colors, so the
       feature goes through the protocol directly. */
    const session = await p.createCDPSession();

    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });

    const fill = await p.$eval(
      "#components [role='meter'][aria-label='Sample progress'] .meter-fill",
      (el) => ({
        adjust: getComputedStyle(el).forcedColorAdjust,
        width: el.getBoundingClientRect().width,
      }),
    );

    expect(fill.adjust).toBe("none");
    expect(fill.width).toBeGreaterThan(0);
  });

  it("has no WCAG 2.2 AA violations in the light theme", async () => {
    const p = await open();

    /* Light is forced, not assumed: the head stamp follows
       prefers-color-scheme when nothing is stored, so on a
       dark-preference machine the page would otherwise arrive dark
       and an unforced "light" pass would audit dark twice. */
    await p.evaluate(() => {
      delete document.documentElement.dataset.theme;
    });

    const violations = await runAxe(p);
    expect(violations, report("light", violations)).toEqual([]);
  }, 60_000);

  it("has no WCAG 2.2 AA violations in the dark theme", async () => {
    const p = await open();

    await p.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });

    /* One rAF tick so the dark token layer's cascade has actually
       applied before axe reads computed colors. */
    await p.evaluate(async () => {
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
    });

    const violations = await runAxe(p);
    expect(violations, report("dark", violations)).toEqual([]);
  }, 60_000);

  /* The loading-state wrapper (.img-frame) must be exactly its image's
     box in every SmartImage consumer, or the frame and label would sit
     off the picture and the wrapper would be a layout change. */
  async function frameMismatches(
    p: Page,
  ): Promise<{ containers: number; out: string[] }> {
    return p.evaluate(() => {
      const sel =
        ".blog-image, .gallery-frame, .media-text-media, .step-media, .post-item-image";

      const out: string[] = [];
      const containers = document.querySelectorAll(sel);

      for (const c of containers) {
        const imgs = c.querySelectorAll("img");
        const frames = c.querySelectorAll(".img-frame");

        /* One frame per image: a Step with two photos has two. */
        if (frames.length !== imgs.length) {
          out.push(
            `${c.className}: ${String(frames.length)} frames for ${String(imgs.length)} images`,
          );
        }

        for (const frame of frames) {
          const img = frame.querySelector("img");

          if (!img) {
            out.push(`${c.className}: frame without img`);
            continue;
          }

          const f = frame.getBoundingClientRect();
          const i = img.getBoundingClientRect();

          for (const side of ["left", "top", "right", "bottom"] as const) {
            if (Math.abs(f[side] - i[side]) > 0.5) {
              out.push(
                `${c.className} ${side}: frame ${String(f[side])} img ${String(i[side])}`,
              );
            }
          }
        }
      }

      return { containers: containers.length, out };
    });
  }

  it("every SmartImage wrapper is exactly its image's box, desktop and phone", async () => {
    const desktop = await frameMismatches(await open());

    /* Zero wrappers found would pass the mismatch check vacuously. */
    expect(desktop.containers, "desktop: no SmartImage found").toBeGreaterThan(
      0,
    );

    expect(desktop.out).toEqual([]);
    await page?.close();
    const phone = await frameMismatches(await openPhone());
    expect(phone.containers, "phone: no SmartImage found").toBeGreaterThan(0);
    expect(phone.out).toEqual([]);
  }, 30_000);

  /* A card names whoever wrote the post, so the author line must take a
     real person's name as it is: a handle with no break point wraps
     inside the card instead of widening it, and nothing recapitalizes
     it ("danah boyd" stays lowercase). */
  const HANDLE =
    "sam_rivera_makes_small_walking_robots_out_of_old_coat_hangers_and_tape";

  for (const width of ["desktop", "phone"] as const) {
    it(`a long unbroken author name wraps inside its card (${width})`, async () => {
      const p = width === "phone" ? await openPhone() : await open();

      const m = await p.$$eval(
        "#components .demo-card-grid .post-item",
        (cards, handle) => {
          const card = cards.find((c) =>
            c.querySelector(".post-author")?.textContent.includes(handle),
          );

          if (!card) return null;
          const content = card.querySelector(".post-item-content");
          const meta = card.querySelector(".entry-meta");
          const author = card.querySelector(".post-author");
          if (!content || !meta || !author) return null;
          const c = content.getBoundingClientRect();
          const a = author.getBoundingClientRect();

          return {
            metaOverflow: meta.scrollWidth - meta.clientWidth,
            cardOverflow: card.scrollWidth - card.clientWidth,
            authorRight: a.right,
            contentRight: c.right,
            /* The wrapping name must not squeeze the person glyph. */
            iconWidth: author.querySelector("svg")?.getBoundingClientRect()
              .width,
            docOverflow:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          };
        },
        HANDLE,
      );

      expect(m).not.toBeNull();
      expect(m?.metaOverflow).toBeLessThanOrEqual(0);
      expect(m?.cardOverflow).toBeLessThanOrEqual(0);
      expect(m?.authorRight).toBeLessThanOrEqual((m?.contentRight ?? 0) + 0.5);
      expect(m?.docOverflow).toBeLessThanOrEqual(0);
      expect(m?.iconWidth).toBe(11);
    }, 30_000);
  }

  it("a card's author name keeps its own capitalization", async () => {
    const p = await open();

    const transforms = await p.$$eval(
      "#components .demo-card-grid .post-author",
      (els) => els.map((e) => getComputedStyle(e).textTransform),
    );

    expect(transforms.length).toBeGreaterThan(0);
    expect(new Set(transforms)).toEqual(new Set(["none"]));
  }, 30_000);

  it("a post card's hover zoom still scales the image, not its wrapper, inside the clip", async () => {
    const p = await open();
    await p.hover(".post-item");

    await p.waitForFunction(() => {
      const img = document.querySelector(".post-item-image img");
      return img ? getComputedStyle(img).transform !== "none" : false;
    });

    const m = await p.$eval(".post-item-image", (box) => {
      const frame = box.querySelector(".img-frame");
      const img = box.querySelector("img");

      return {
        clip: getComputedStyle(box).overflow,
        frame: frame ? getComputedStyle(frame).transform : "missing",
        img: img ? getComputedStyle(img).transform : "missing",
      };
    });

    expect(m.clip).toBe("hidden");
    expect(m.frame).toBe("none");
    expect(m.img).toMatch(/^matrix\(/);
  }, 30_000);

  /* Samples the specimen's three dots every 100ms across one 2s loop
     and reports, per dot, whether it was ever hidden. */
  async function dotsEverHidden(p: Page): Promise<boolean[]> {
    return p.evaluate(async () => {
      const dots = [
        ...document.querySelectorAll(".demo-img-loading .img-loading-dots i"),
      ];

      const hidden = dots.map(() => false);

      for (let t = 0; t < 21; t++) {
        dots.forEach((d, i) => {
          if (getComputedStyle(d).visibility === "hidden") hidden[i] = true;
        });

        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      return hidden;
    });
  }

  it("the loading dots step through their loop", async () => {
    const p = await open({ animate: true });
    expect(await dotsEverHidden(p)).toEqual([true, true, true]);
  }, 30_000);

  it("under reduced motion the loading dots hold at three", async () => {
    const p = await open({ animate: true });

    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);

    expect(await dotsEverHidden(p)).toEqual([false, false, false]);
  }, 30_000);

  it("the loading specimen shows the frame and the label in both themes", async () => {
    const p = await open();
    const surfaces: string[] = [];

    for (const theme of ["light", "dark"]) {
      await p.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);

      surfaces.push(await surfaceColor(p));

      /* The label crossfades in over 0.35s; wait for it to land. */
      await p.waitForFunction(
        () => {
          const label = document.querySelector(
            ".demo-img-loading .img-loading",
          );

          return label ? getComputedStyle(label).opacity === "1" : false;
        },
        { timeout: 5000 },
      );

      const m = await p.evaluate(() => {
        const frame = document.querySelector(".demo-img-loading");
        const label = frame?.querySelector(".img-loading");
        const prompt = frame?.querySelector(".img-loading-prompt");
        const probe = document.createElement("span");
        probe.style.color = "var(--accent-1-ink)";
        document.body.append(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();

        return {
          loading: frame?.hasAttribute("data-loading") ?? false,
          frameOn: frame ? getComputedStyle(frame, "::before").opacity : "",
          text: label?.textContent ?? "",
          prompt: prompt ? getComputedStyle(prompt).color : "",
          accent,
        };
      });

      expect(m.loading, theme).toBe(true);
      expect(m.text, theme).toBe("$>Loading...");
      expect(m.prompt, theme).toBe(m.accent);
      expect(m.frameOn, theme).toBe("1");
    }

    expect(surfaces[0], "the theme never changed").not.toBe(surfaces[1]);
  }, 30_000);

  /* A frame can be any size, down to an icon, and the label is
     decoration: it shows only where all of it fits, and a frame too
     small for it shows none rather than spilling over its neighbors.
     Checked at 100% and 200% text (WCAG 1.4.4), since the label's
     width follows the text size. */
  it("the loading label shows only in a frame wide enough to hold it", async () => {
    const p = await open();

    for (const size of ["100%", "200%"]) {
      const m = await p.evaluate(async (s) => {
        document.documentElement.style.fontSize = s;
        const demo = document.querySelector(".demo-img-loading");
        if (!demo) return null;
        const frames: HTMLElement[] = [];

        for (let w = 16; w <= 320; w += 4) {
          const f = demo.cloneNode(true) as HTMLElement;
          f.classList.remove("demo-img-loading");
          f.style.cssText = `display: block; position: relative; width: ${w}px; height: 44px;`;
          document.body.append(f);
          frames.push(f);
        }

        await new Promise((done) => requestAnimationFrame(done));

        const rows = frames.map((f) => {
          const row = f.querySelector<HTMLElement>(".img-loading-row");
          const fr = f.getBoundingClientRect();
          const rr = row?.getBoundingClientRect();

          return {
            width: fr.width,
            shown: row ? getComputedStyle(row).display !== "none" : false,
            inside: rr
              ? rr.left >= fr.left - 0.5 && rr.right <= fr.right + 0.5
              : false,
            natural: row?.scrollWidth ?? 0,
          };
        });

        for (const f of frames) f.remove();
        document.documentElement.style.fontSize = "";
        return rows;
      }, size);

      expect(m, "no loading specimen on the page").not.toBeNull();
      const rows = m ?? [];
      const natural = Math.max(...rows.map((r) => r.natural));
      expect(natural, size).toBeGreaterThan(0);

      for (const r of rows) {
        const fits = r.width >= natural - 0.5;

        expect({ size, width: r.width, shown: r.shown }).toEqual({
          size,
          width: r.width,
          shown: fits,
        });

        if (r.shown) {
          expect({ size, width: r.width, inside: r.inside }).toEqual({
            size,
            width: r.width,
            inside: true,
          });
        }
      }
    }
  }, 30_000);

  /* The category row's targets (24px for 2.5.8, plus 2px headroom) must not cost the ring or
     the one-line ellipsis: each link's border box stays inside the
     row's clip box, so the inset focus ring keeps all four sides, and
     the row stays a single line however many categories a card has. */
  it("card category links reach 26px inside the row's clip box, on one line", async () => {
    const p = await open();

    const m = await p.$$eval(".entry-cat .post-categories", (rows) =>
      rows.map((row) => {
        const r = row.getBoundingClientRect();
        const style = getComputedStyle(row);

        return {
          nowrap: style.whiteSpace === "nowrap",
          links: [...row.querySelectorAll("a")].map((a) => {
            const l = a.getBoundingClientRect();

            return {
              height: l.height,
              top: l.top,
              bottom: l.bottom,
              clipTop: r.top,
              clipBottom: r.bottom,
            };
          }),
        };
      }),
    );

    expect(m.length).toBeGreaterThan(0);

    for (const row of m) {
      expect(row.nowrap).toBe(true);

      expect(row.links.length, "a category row with no links").toBeGreaterThan(
        0,
      );

      for (const l of row.links) {
        /* 24px is the 2.5.8 floor; the card keeps 2px over it so a
           rounding change fails here before it fails the criterion. */
        expect(l.height).toBeGreaterThanOrEqual(26);
        expect(l.top).toBeGreaterThanOrEqual(l.clipTop);
        expect(l.bottom).toBeLessThanOrEqual(l.clipBottom);
      }
    }
  }, 30_000);

  /* The title link sits 1px under the category row, so it cannot lean
     on 2.5.8's spacing exception: a chip over the title's center clips
     its 24px circle (the blog's archive hit it). Each line of the link
     is a 24px target by itself, from inline padding that moves no line:
     the title block stays its lines times its line-height. At 390px the
     title is 16px on a 20.8px line, the size that fell short. */
  it.each([
    ["at 1280px", () => open()],
    ["at 390px", () => openPhone()],
  ])(
    "card title links are 24px targets on every line, without moving a line, %s",
    async (_, opener) => {
      const p = await opener();

      const m = await p.$$eval(".post-item .entry-title", (titles) =>
        titles.map((t) => {
          const a = t.querySelector("a");
          if (!a) throw new Error("a card title with no link");
          const rects = [...a.getClientRects()].map((r) => r.height);
          const lineHeight = parseFloat(getComputedStyle(t).lineHeight);

          return {
            rects,
            height: t.getBoundingClientRect().height,
            lines: Math.round(t.getBoundingClientRect().height / lineHeight),
            lineHeight,
          };
        }),
      );

      expect(m.length).toBeGreaterThan(0);

      for (const t of m) {
        for (const h of t.rects) expect(h).toBeGreaterThanOrEqual(24);
        expect(t.height).toBeCloseTo(t.lines * t.lineHeight, 0);
      }
    },
    30_000,
  );

  /* No demo card has more categories than fit, so this one is given
     some: the row must overflow and ellipsize on its single line, never
     wrap to a second, and the added links keep their 26px boxes inside
     the clip like the rest. */
  it("a card with more categories than fit ellipsizes on one line", async () => {
    const p = await open();

    const m = await p.$eval(".entry-cat .post-categories", (row) => {
      const before = row.getBoundingClientRect().height;
      const first = row.querySelector("a");
      if (!first) throw new Error("no category link in the first card");

      for (let i = 0; i < 12; i++) {
        row.append(", ", first.cloneNode(true));
      }

      const r = row.getBoundingClientRect();
      const last = row.querySelector("a:last-of-type")?.getBoundingClientRect();

      return {
        before,
        after: r.height,
        overflows: row.scrollWidth > row.clientWidth,
        ellipsis: getComputedStyle(row).textOverflow === "ellipsis",
        lastTop: last?.top ?? 0,
        lastBottom: last?.bottom ?? 0,
        clipTop: r.top,
        clipBottom: r.bottom,
      };
    });

    expect(m.overflows).toBe(true);
    expect(m.ellipsis).toBe(true);
    expect(m.after).toBe(m.before);
    expect(m.lastTop).toBeGreaterThanOrEqual(m.clipTop);
    expect(m.lastBottom).toBeLessThanOrEqual(m.clipBottom);
  }, 30_000);

  it("dispatching an input on base 1 repaints --brand-1-500 and a rendered accent element", async () => {
    const p = await open();
    await p.click("[data-palette-editor] summary");
    await p.waitForSelector(ACCENT_1_CHIP);

    const before = await p.$eval(
      ACCENT_1_CHIP,
      (el) => getComputedStyle(el).backgroundColor,
    );

    await p.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>(
        'input[data-palette-base="1"]',
      );

      if (!input) throw new Error("no base-1 input");
      input.value = "#2f9e44";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    /* the editor applies a pick on the next animation frame */
    await p.waitForFunction(
      () =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--brand-1-500")
          .trim() === "#2f9e44",
    );

    const after = await p.$eval(
      ACCENT_1_CHIP,
      (el) => getComputedStyle(el).backgroundColor,
    );

    expect(after, "the accent-1 chip's painted color never changed").not.toBe(
      before,
    );

    /* the token sheet's hex readout follows the pick (token-hexes.ts
       refreshes on the html style mutation, an async observer tick) */
    await p.waitForFunction(
      () =>
        document.querySelector('[data-token-hex="--accent-1"]')?.textContent ===
        "#2f9e44",
    );
  }, 30_000);

  it("the copyable css block declares exactly the override properties", async () => {
    const p = await open();

    /* Same two-type-worlds note as palette-editor.ts's copy handler:
       strict DOM sees string | null, the lint project sees string. */

    const text = await p.$eval(
      "[data-palette-css]",
      (el) => el.textContent || "",
    );

    expect(text).toMatch(/^:root \{$/m);
    const names = [...text.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]);

    expect(names).toEqual(RAMP_ORDER);
  }, 30_000);

  it("applying a preset recolors a highlighted keyword span and the code block's ground", async () => {
    const p = await open();
    /* The code-vars transformer emits var(--code-token-keyword) on
       keyword spans and var(--code-bg) on the pre at build; both
       variables derive from accent 1, so an applied palette must
       repaint real syntax and the island's own ground. */
    const KEYWORD_SPAN = '.code-block span[style*="--code-token-keyword"]';
    const PRE = ".code-block pre";
    await p.waitForSelector(KEYWORD_SPAN);

    const before = await p.$eval(
      KEYWORD_SPAN,
      (el) => getComputedStyle(el).color,
    );

    const beforeBg = await p.$eval(
      PRE,
      (el) => getComputedStyle(el).backgroundColor,
    );

    await p.click("[data-palette-editor] summary");
    await p.click('[data-palette-preset][data-base-1="#2f9e44"]');

    /* The editor applies a preset on the next animation frame; wait for
       the repaint rather than reading the span at once. On a timeout the
       assertion below reports the unchanged color. */
    await p
      .waitForFunction(
        (sel: string, was: string) => {
          const el = document.querySelector(sel);
          return el !== null && getComputedStyle(el).color !== was;
        },
        { timeout: 5000 },
        KEYWORD_SPAN,
        before,
      )
      .catch(() => undefined);

    const after = await p.$eval(
      KEYWORD_SPAN,
      (el) => getComputedStyle(el).color,
    );

    expect(after, "the keyword span's painted color never changed").not.toBe(
      before,
    );

    const afterBg = await p.$eval(
      PRE,
      (el) => getComputedStyle(el).backgroundColor,
    );

    expect(afterBg, "the code ground's painted color never changed").not.toBe(
      beforeBg,
    );
  }, 30_000);

  it("only the forced demo editor note reaches the built page", async () => {
    const p = await open();
    /* EditorNote defaults to dev-server-only, and the preview server
       serves a real build: the page's two real notes must be absent,
       while the Content section's shown={true} demo instance is the
       one that may (and must) render. The text checks catch a leaked
       real note and any plain-text marker regression. */
    const notes = await p.$$eval(".editor-note", (els) => els.length);
    expect(notes).toBe(1);
    const html = await p.content();
    expect(html).not.toContain("Curt has to supply");
    expect(html).not.toContain("Curt fill in");
  }, 30_000);

  /* A gap between two tags on separate source lines is dropped by
     Astro's HTML compression, unlike a newline next to text. The
     2026-09-10 Prettier pass split these spans onto two lines and the
     links read "Previous:Older post" on every consumer until 2026-11-24. */
  it("the post navigation reads its label, a space, then the title", async () => {
    const p = await open();

    const links = await p.$$eval(".post-navigation a", (els) =>
      els.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, " ")),
    );

    expect(links.length).toBe(2);

    for (const text of links) {
      expect(text).toMatch(/^(Next|Previous): \S/);
    }
  });

  it("a PostLink to a draft degrades to text and a fallback stands in", async () => {
    const p = await open();
    const html = await p.content();

    /* The draft is never linked, and its tip never ships. */
    expect(html).not.toMatch(/href="[^"]*sample-draft/);
    expect(html).not.toContain('data-tooltip="Sample draft"');

    /* The name stays in the sentence as plain text. */
    const pending = await p.$eval(".sample-pending-link", (el) => ({
      text: el.textContent || "",
      links: el.querySelectorAll("a").length,
    }));

    expect(pending.text).toContain("the sample draft");
    expect(pending.links).toBe(0);

    /* A hidden passage shows its fallback; a visible one never does. */
    expect(html).toContain(
      "This fallback stands in while the draft is unpublished.",
    );

    expect(html).not.toContain("This passage waits for the draft.");
    expect(html).not.toContain("This passage never renders");
    expect(html).not.toContain("This fallback never renders");
  }, 30_000);

  it("a popout opens below its trigger, outside the table scroller, and follows it", async () => {
    const p = await open();
    /* Row two, not row one: an anchored popout covering the next row's
       own trigger is accepted desktop popover behavior (you press
       outside or Esc, then open the next), so opening row one first
       would leave row two unreachable by a real click. Row two has
       nothing below it in this three-row demo to cover. */
    await p.click("#demo-popout-2");

    const first = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      const t = document.getElementById("demo-popout-2");
      if (!(s instanceof HTMLDialogElement) || !t) throw new Error("missing");
      const sr = s.getBoundingClientRect();
      const tr = t.getBoundingClientRect();

      return {
        open: s.open,
        anchored: s.classList.contains("is-anchored"),
        parentIsBody: s.parentElement === document.body,
        gap: sr.top - tr.bottom,
        width: sr.width,
        label: s.querySelector(".popout-label")?.textContent ?? "",
      };
    });

    expect(first.open).toBe(true);
    expect(first.anchored).toBe(true);
    expect(first.parentIsBody).toBe(true);
    expect(first.gap).toBeGreaterThan(0);
    expect(first.width).toBeGreaterThan(40);
    expect(first.label).toBe("Row two");

    /* Scroll the page; after a frame the box keeps the same gap.
       behavior: "instant" overrides the site's global smooth scroll
       (packages/css/src/base/reset.css), which otherwise spreads a
       scrollBy over several frames and leaves the trigger and the
       still-catching-up surface briefly a few px apart: a real effect
       of a site-wide reset the brief's plain scrollBy(0, 40) did not
       anticipate, not a placement defect (verified: the same click and
       read comes back diff 0 with an instant scroll, and a repeatable
       diff 4 with the default smooth one). */
    const gapAfter = await p.evaluate(async () => {
      window.scrollBy({ top: 40, behavior: "instant" });

      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });

      const s = document.querySelector("dialog.popout");
      const t = document.getElementById("demo-popout-2");
      if (!s || !t) throw new Error("missing");
      return s.getBoundingClientRect().top - t.getBoundingClientRect().bottom;
    });

    expect(Math.abs(gapAfter - first.gap)).toBeLessThanOrEqual(1);

    /* The trigger in the row above swaps content and stays open past
       the queued close event of the first, even though it sits under
       where row two's popout was open a moment ago. */
    await p.click("#demo-popout-1");

    await p.waitForFunction(
      (label) => {
        const s = document.querySelector("dialog.popout");
        return (
          s instanceof HTMLDialogElement &&
          s.open &&
          s.querySelector(".popout-label")?.textContent === label
        );
      },
      {},
      "Row one",
    );

    const second = await p.$eval("dialog.popout", (s) => ({
      open: s.open,
      label: s.querySelector(".popout-label")?.textContent ?? "",
      hasLink: s.querySelector(".popout-body a") !== null,
    }));

    expect(second).toEqual({ open: true, label: "Row one", hasLink: true });
  });

  /* The demo keeps search on and points it at a stand-in page; the
     privacy page opts out, so the false case stays demoed. */
  it("the header renders no search block when searchAction is false", async () => {
    const p = await open();

    await p.goto(`${ORIGIN}/privacy/`, { waitUntil: "networkidle0" });

    const found = await p.$eval(".site-header", (h) => ({
      block: h.querySelector(".navigation-search") !== null,
      form: h.querySelector('form[role="search"]') !== null,
    }));

    expect(found).toEqual({ block: false, form: false });
  });

  it("the header's search form posts to the stand-in page", async () => {
    const p = await open();

    const form = await p.$eval('.site-header form[role="search"]', (f) => ({
      action: f.getAttribute("action"),
      field: f.querySelector("input[type=search]")?.getAttribute("name"),
    }));

    expect(form).toEqual({ action: "/search/", field: "s" });

    const sitemap = await (await fetch(`${ORIGIN}/sitemap-0.xml`)).text();
    expect(sitemap).not.toContain("/search/</loc>");

    /* Submitted the way a reader does: open the flyout, type, Enter. */
    await p.click(".navigation-search-icon");
    await p.waitForSelector(".site-header .search-field", { visible: true });
    await p.type(".site-header .search-field", "sample");

    const [res] = await Promise.all([
      p.waitForNavigation({ waitUntil: "networkidle0" }),
      p.keyboard.press("Enter"),
    ]);

    await stopMotion(p);

    const landed = new URL(p.url());
    expect(`${landed.pathname}${landed.search}`).toBe("/search/?s=sample");
    expect(res?.status()).toBe(200);

    expect(
      await p.$eval('meta[name="robots"]', (m) => m.getAttribute("content")),
    ).toBe("noindex");

    expect(await p.$$eval("main", (els) => els.length)).toBe(1);
    expect(await p.$$eval("h1", (els) => els.length)).toBe(1);

    for (const theme of ["light", "dark"] as const) {
      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      await settleFrames(p);
      const violations = await runAxe(p);

      expect(violations, report(`${theme}, /search/`, violations)).toEqual([]);
    }
  }, 60_000);

  it("the header home link shows the site name when the title slot is empty", async () => {
    const p = await open();

    const text = await p.$eval(".site-header .site-title a", (a) =>
      a.textContent.trim(),
    );

    expect(text).toBe(SITE_NAME);
  });

  it("the Frame section ships a worked title slot example", async () => {
    const p = await open();

    const text = await p.$eval(
      ".demo-title-slot-sample",
      (el) => el.textContent || "",
    );

    expect(text).toContain('slot="title"');
    expect(text).toContain("<Masthead");
  });

  it("the Popout subsection ships a worked example matching the demo", async () => {
    const p = await open();

    const text = await p.$eval(
      ".demo-popout-sample",
      (el) => el.textContent || "",
    );

    expect(text).toContain("<Popout");
    expect(text).toContain("mountPopouts");
    expect(text).toContain("components/Popout.astro");
  });

  it("a popout inside a horizontally scrolled table follows the scroller, unclipped", async () => {
    const p = await open();

    /* The demo table is not wide enough to overflow .table-scroll on
       its own; widen it only for this test (never the shipped demo
       markup or CSS) so the scroller actually has somewhere to scroll
       to. */
    await p.evaluate(() => {
      const table = document.getElementById("demo-popout-1")?.closest("table");
      if (!(table instanceof HTMLElement)) throw new Error("missing table");
      table.style.minWidth = "2000px";
    });

    await p.click("#demo-popout-1");

    const before = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      const t = document.getElementById("demo-popout-1");
      const scroller = t?.closest(".table-scroll");

      if (!(s instanceof HTMLDialogElement) || !t || !scroller) {
        throw new Error("missing");
      }

      return {
        open: s.open,
        parentIsBody: s.parentElement === document.body,
        left: s.getBoundingClientRect().left,
        width: s.getBoundingClientRect().width,
        triggerLeft: t.getBoundingClientRect().left,
        scrollLeftBefore: (scroller as HTMLElement).scrollLeft,
      };
    });

    expect(before.open).toBe(true);
    /* Not a descendant of the scroller, so nothing about it clips: the
       surface sits on <body>, and its full width renders regardless of
       the scroller's own overflow-x box. */
    expect(before.parentIsBody).toBe(true);
    expect(before.width).toBeGreaterThan(40);

    /* Scroll the inner .table-scroll box, not the window: a capturing
       document listener sees this even though the scroll event does
       not bubble from the inner scroller. */
    const after = await p.evaluate(async () => {
      const t = document.getElementById("demo-popout-1");
      const scroller = t?.closest(".table-scroll");
      if (!t || !(scroller instanceof HTMLElement)) throw new Error("missing");
      scroller.scrollBy({ left: 150, behavior: "instant" });

      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });

      const s = document.querySelector("dialog.popout");
      if (!(s instanceof HTMLDialogElement)) throw new Error("missing");

      return {
        open: s.open,
        left: s.getBoundingClientRect().left,
        width: s.getBoundingClientRect().width,
        triggerLeft: t.getBoundingClientRect().left,
        scrollLeftAfter: scroller.scrollLeft,
      };
    });

    expect(after.open).toBe(true);
    expect(after.scrollLeftAfter).toBeGreaterThan(before.scrollLeftBefore);
    /* Still full width after the scroller moved: the box was never cut
       down to whatever sliver of it the scroller's own box still
       overlaps. */
    expect(after.width).toBeGreaterThan(40);

    const triggerDelta = before.triggerLeft - after.triggerLeft;
    const surfaceDelta = before.left - after.left;
    expect(triggerDelta).toBeGreaterThan(0);
    expect(Math.abs(surfaceDelta - triggerDelta)).toBeLessThanOrEqual(1);
  });

  it("at phone width a popout is a modal sheet and the backdrop closes it", async () => {
    const p = await openPhone();
    await p.click("#demo-popout-1");

    const state = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      if (!(s instanceof HTMLDialogElement)) throw new Error("missing");
      const r = s.getBoundingClientRect();

      return {
        modal: s.matches(":modal"),
        sheet: s.classList.contains("is-sheet"),
        locked: document.documentElement.classList.contains("popout-open"),
        bottomGap: Math.round(window.innerHeight - r.bottom),
        fullWidth: Math.round(r.width) === document.documentElement.clientWidth,
      };
    });

    expect(state).toEqual({
      modal: true,
      sheet: true,
      locked: true,
      bottomGap: 0,
      fullWidth: true,
    });

    /* A tap near the top of the viewport lands on the backdrop. */
    await p.mouse.click(20, 20);

    await p.waitForFunction(
      () => !document.querySelector<HTMLDialogElement>("dialog.popout")?.open,
    );

    const after = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      if (!(s instanceof HTMLDialogElement)) throw new Error("missing");

      return {
        open: s.open,
        locked: document.documentElement.classList.contains("popout-open"),
      };
    });

    expect(after).toEqual({ open: false, locked: false });
  });

  it("near the viewport bottom a popout flips above its trigger", async () => {
    const p = await open();

    await p.evaluate(() => {
      const t = document.getElementById("demo-popout-2");
      if (!t) throw new Error("missing");
      const r = t.getBoundingClientRect();

      window.scrollBy({
        top: r.bottom - (window.innerHeight - 24),
        behavior: "instant",
      });
    });

    await p.click("#demo-popout-2");

    const r = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      const t = document.getElementById("demo-popout-2");
      if (!(s instanceof HTMLDialogElement) || !t) throw new Error("missing");

      return {
        open: s.open,
        boxBottom: s.getBoundingClientRect().bottom,
        triggerTop: t.getBoundingClientRect().top,
        triggerBottom: t.getBoundingClientRect().bottom,
        vh: window.innerHeight,
      };
    });

    expect(r.open).toBe(true);
    /* The setup held: no room for the box below the trigger. */
    expect(r.triggerBottom).toBeGreaterThan(r.vh - 60);
    expect(r.boxBottom).toBeLessThanOrEqual(r.triggerTop);
  });

  it("near the right edge a popout clamps inside the viewport", async () => {
    const p = await open();

    /* Pinned to the right edge in-test only (never the shipped demo
       markup or CSS): the demo table sits at the left of the column. */
    await p.$eval("#demo-popout-2", (t) => {
      t.scrollIntoView({ block: "center", behavior: "instant" });
      const top = t.getBoundingClientRect().top;
      const b = t as HTMLElement;
      b.style.position = "fixed";
      b.style.right = "4px";
      b.style.top = `${String(top)}px`;
    });

    await p.click("#demo-popout-2");

    const r = await p.evaluate(() => {
      const s = document.querySelector("dialog.popout");
      const t = document.getElementById("demo-popout-2");
      if (!(s instanceof HTMLDialogElement) || !t) throw new Error("missing");
      const sr = s.getBoundingClientRect();

      return {
        open: s.open,
        left: sr.left,
        right: sr.right,
        triggerLeft: t.getBoundingClientRect().left,
        vw: window.innerWidth,
      };
    });

    expect(r.open).toBe(true);
    /* Left-aligned to the trigger it would have run off screen. */
    expect(r.left).toBeLessThan(r.triggerLeft);
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(r.vw - 30);
  });

  it("an anchored open, by click or by Enter, leaves the page scroll alone", async () => {
    const p = await open();

    await p.$eval("#demo-popout-1", (t) => {
      t.scrollIntoView({ block: "center", behavior: "instant" });
    });

    const before = await p.evaluate(() => window.scrollY);
    await p.click("#demo-popout-1");
    await settleFrames(p);
    expect(await popoutOpen(p)).toBe(true);
    expect(await p.evaluate(() => window.scrollY)).toBe(before);

    await p.keyboard.press("Escape");
    expect(await popoutOpen(p)).toBe(false);
    await p.keyboard.press("Enter");
    await settleFrames(p);
    expect(await popoutOpen(p)).toBe(true);
    expect(await p.evaluate(() => window.scrollY)).toBe(before);
  });

  it("the keyboard opens the popout, reaches its link, and leaves it", async () => {
    const p = await open();

    await p.$eval("#demo-popout-1", (t) => {
      t.scrollIntoView({ block: "center", behavior: "instant" });
      (t as HTMLElement).focus();
    });

    await p.keyboard.press("Enter");
    expect(await popoutOpen(p)).toBe(true);

    let reached = false;

    for (let i = 0; i < 4 && !reached; i++) {
      await p.keyboard.press("Tab");

      reached = await p.evaluate(
        () =>
          document.activeElement?.matches("dialog.popout .popout-body a") ??
          false,
      );
    }

    expect(reached).toBe(true);

    await p.keyboard.press("Escape");
    expect(await popoutOpen(p)).toBe(false);
    expect(await activeId(p)).toBe("demo-popout-1");

    /* Shift+Tab off the box's first stop hands focus back to the
       trigger; Tab off its last stop moves on past the trigger. */
    await p.keyboard.press("Enter");
    expect(await popoutOpen(p)).toBe(true);
    await p.keyboard.down("Shift");
    await p.keyboard.press("Tab");
    await p.keyboard.up("Shift");
    await settleFrames(p);
    expect(await popoutOpen(p)).toBe(false);
    expect(await activeId(p)).toBe("demo-popout-1");

    await p.keyboard.press("Enter");
    expect(await popoutOpen(p)).toBe(true);

    for (let i = 0; i < 6 && (await popoutOpen(p)); i++) {
      await p.keyboard.press("Tab");
      await settleFrames(p);
    }

    expect(await popoutOpen(p)).toBe(false);

    const landed = await p.evaluate(() => {
      const t = document.getElementById("demo-popout-1");
      const a = document.activeElement;
      return Boolean(
        t &&
        a &&
        a !== document.body &&
        t.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING &&
        !a.closest("footer"),
      );
    });

    expect(landed).toBe(true);
  });

  it("the sheet locks page scroll and hands it back where it was", async () => {
    const p = await openPhone();
    const before = await p.evaluate(() => window.scrollY);
    await p.click("#demo-popout-1");
    expect(await popoutOpen(p)).toBe(true);
    expect(await p.evaluate(() => window.scrollY)).toBe(before);

    /* A wheel over the backdrop would chain to the page if the lock
       did not hold. */
    await p.mouse.move(20, 20);
    await p.mouse.wheel({ deltaY: 400 });
    await settleFrames(p);
    expect(await popoutOpen(p)).toBe(true);
    expect(await p.evaluate(() => window.scrollY)).toBe(before);

    await p.keyboard.press("Escape");
    await settleFrames(p);
    expect(await popoutOpen(p)).toBe(false);
    expect(await p.evaluate(() => window.scrollY)).toBe(before);

    /* The same wheel scrolls the page once the sheet is gone, so the
       held scroll above was the lock and not a dead gesture. */
    await p.mouse.wheel({ deltaY: 400 });
    await p.waitForFunction((y) => window.scrollY > y, {}, before);
    expect(await p.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  });

  it("has no WCAG 2.2 AA violations with the sheet open at phone width", async () => {
    const p = await openPhone();
    await p.click("#demo-popout-1");
    expect(await popoutOpen(p)).toBe(true);
    const violations = await runAxe(p);

    expect(violations, report("phone, sheet open", violations)).toEqual([]);
  }, 60_000);

  /* Phones start the footer's Feeds and Ecosystem groups closed, so the
     page-wide passes above never audit those lists (the sheet pass sees
     only the open Site group). Open every group, audit both themes, and
     pin the desktop list styling so the phone-only fix cannot leak
     upward. */
  it("has no WCAG 2.2 AA violations in the open phone footer, in both themes", async () => {
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const p = await phonePage(browser);
    page = p;

    await isolate(p);
    await stillGoto(p, "/");

    await p.evaluate(() => {
      for (const d of document.querySelectorAll<HTMLDetailsElement>(
        "details.footer-sitemap-collapsible",
      )) {
        d.open = true;
      }

      document
        .querySelector(".footer-sitemap")
        ?.scrollIntoView({ block: "center", behavior: "instant" });
    });

    for (const theme of ["light", "dark"] as const) {
      await p.evaluate(async (t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;

        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
        });
      }, theme);

      const violations = await runAxe(p);

      expect(
        violations,
        report(`phone, footer open, ${theme}`, violations),
      ).toEqual([]);
    }

    /* Every row keeps one rhythm, links or not: the Ecosystem list
       mixes links with plain-text items (the current site, pending
       entries), and a 24px line on the links alone left those rows
       shorter. */
    const rows = await p.$$eval(".footer-sitemap-group li", (lis) =>
      lis.map((li) => li.getBoundingClientRect().height),
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((h) => Math.round(h)))).toEqual(new Set([24]));

    const desk = await desktopPage(browser);

    try {
      await isolate(desk);
      await desk.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

      const desktop = await desk.$eval(".footer-sitemap-group li", (li) => {
        const a = li.querySelector("a");

        return {
          margin: getComputedStyle(li).marginTop,
          lineHeight: getComputedStyle(li).lineHeight,
          display: a ? getComputedStyle(a).display : "",
        };
      });

      expect(desktop.margin).toBe("4px");
      expect(desktop.lineHeight).not.toBe("24px");
      expect(desktop.display).toBe("inline");
    } finally {
      await desk.close();
    }
  }, 90_000);

  it("has no WCAG 2.2 AA violations with a popout open, in both themes", async () => {
    for (const theme of ["light", "dark"] as const) {
      const p = await open();

      await p.evaluate(async (t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;

        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
        });
      }, theme);

      await p.click("#demo-popout-1");
      const violations = await runAxe(p);

      expect(violations, report(`${theme}, popout open`, violations)).toEqual(
        [],
      );

      await p.close();
      page = undefined;
    }
  }, 120_000);

  it("the PostLink demo's resolved link lands on a real page", async () => {
    const p = await open();

    const href = await p.$eval(
      "#components a[href$='/sample-published/']",
      (a) => a.getAttribute("href"),
    );

    const res = await stillGoto(p, href ?? "");

    expect(res?.status()).toBe(200);
    expect(await p.$eval("h1", (h) => h.textContent)).toMatch(/sample post/i);

    for (const theme of ["light", "dark"] as const) {
      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      await settleFrames(p);
      const violations = await runAxe(p);

      expect(violations, report(`${theme}, sample post`, violations)).toEqual(
        [],
      );
    }
  }, 60_000);

  /* The policy pages (2026-09-29, Terms 2026-10-03): reached from the footer, clean in
     both themes, one main and one h1 each, and listed in the sitemap
     since they are real pages, unlike the sample post. */
  it("the footer's policy links land on real, axe-clean pages", async () => {
    const p = await open();

    /* The policies get their own Rules column, the license included,
       beside Site, More, and Ecosystem (owner call 2026-10-03). */
    const rules = await p.$$eval(".footer-sitemap-group", (groups) => {
      const g = groups.find(
        (el) => el.querySelector("h2")?.textContent.trim() === "Rules",
      );

      return g
        ? [...g.querySelectorAll("a")].map((a) => [
            a.textContent.trim(),
            a.getAttribute("href"),
          ])
        : [];
    });

    expect(rules).toEqual([
      ["Privacy", "/privacy/"],
      ["Cookies", "/cookies/"],
      ["Terms", "/terms/"],
      ["Accessibility", "/accessibility/"],
      [
        "MIT License",
        "https://github.com/curthenrichs/half-built-ui/blob/main/LICENSE",
      ],
    ]);

    const hrefs = await p.$$eval("footer a", (links) =>
      links
        .map((a) => a.getAttribute("href"))
        .filter(
          (h) =>
            h === "/privacy/" ||
            h === "/cookies/" ||
            h === "/terms/" ||
            h === "/accessibility/",
        ),
    );

    expect(hrefs.sort()).toEqual([
      "/accessibility/",
      "/cookies/",
      "/privacy/",
      "/terms/",
    ]);

    const sitemap = await (await fetch(`${ORIGIN}/sitemap-0.xml`)).text();

    /* Every load is fresh: another test may already have visited a
       policy page, and a cached revisit answers 304, not 200. */
    await p.setCacheEnabled(false);

    for (const href of hrefs) {
      const res = await stillGoto(p, href);

      expect(res?.status()).toBe(200);
      expect(await p.$$eval("main", (els) => els.length)).toBe(1);
      expect(await p.$$eval("h1", (els) => els.length)).toBe(1);
      expect(sitemap).toContain(`${href}</loc>`);

      for (const theme of ["light", "dark"] as const) {
        await p.evaluate((t) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        await settleFrames(p);
        const violations = await runAxe(p);

        expect(violations, report(`${theme}, ${href}`, violations)).toEqual([]);
      }
    }
  }, 60_000);

  /* A site named in the policy prose is a link, never bare text. */
  it("the policy pages name no domain outside a link", async () => {
    const p = await open();

    for (const path of [
      "/privacy/",
      "/cookies/",
      "/terms/",
      "/accessibility/",
    ]) {
      await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });

      const bare = await p.evaluate(() => {
        const main = document.querySelector("main");
        const found: string[] = [];

        if (!main) return ["no main"];

        const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);

        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (n.parentElement?.closest("a, code")) continue;

          for (const m of (n.textContent ?? "").matchAll(
            /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io)\b/gi,
          )) {
            found.push(m[0]);
          }
        }

        return found;
      });

      expect(bare, path).toEqual([]);
    }
  }, 60_000);

  /* No 404.html once meant Pages answered every unknown URL with the
     homepage and a 200 (a soft 404). The custom page must come back
     with a real 404, render the site chrome, be axe-clean, and stay out
     of the sitemap (2026-10-03). */
  it("an unknown URL gets a real 404 page", async () => {
    const p = await open();

    const res = await stillGoto(p, "/not-a-real-page/");

    expect(res?.status()).toBe(404);
    expect(await p.$$eval("main", (els) => els.length)).toBe(1);
    expect(await p.$$eval("h1", (els) => els.length)).toBe(1);
    expect(await p.$$eval('main a[href="/"]', (els) => els.length)).toBe(1);

    for (const theme of ["light", "dark"] as const) {
      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      await settleFrames(p);
      const violations = await runAxe(p);
      expect(violations, report(`${theme}, 404`, violations)).toEqual([]);
    }

    const sitemap = await (await fetch(`${ORIGIN}/sitemap-0.xml`)).text();
    expect(sitemap).not.toContain("404");
  }, 60_000);

  it("robots.txt welcomes crawlers and AI training", async () => {
    const robots = await (await fetch(`${ORIGIN}/robots.txt`)).text();

    expect(robots).toContain(
      "Content-Signal: search=yes, ai-input=yes, ai-train=yes",
    );

    expect(robots).toContain(
      "Sitemap: https://ui.half-built-robots.com/sitemap-index.xml",
    );
  });

  it("the type scale specimen shows every size stop", async () => {
    const p = await open();

    const names = await p.$$eval(".type-scale [data-size]", (els) =>
      els.map((e) => e.getAttribute("data-size")),
    );

    expect(names).toEqual(["xs", "sm", "base", "md", "lg", "xl", "xxl"]);

    const sizes = await p.$$eval(".type-scale [data-size]", (els) =>
      els.map((e) => parseFloat(getComputedStyle(e).fontSize)),
    );

    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    }
  });

  it("the blog image demo wears the AI Art badge", async () => {
    const p = await open();
    expect(await p.$("#components .blog-image .badge-genai")).not.toBeNull();
  });

  /* The page's own main landmark, not the TwoColumn demo's: the demo
     passes mainTag="div", so "skip to main" and landmark navigation
     land on the page content rather than on placeholder paragraphs. */
  it("each page has exactly one main, and the TwoColumn demo holds none", async () => {
    const p = await open();

    expect(await p.$$eval("main", (els) => els.length)).toBe(1);
    expect(await p.$$eval("h1", (els) => els.length)).toBe(1);
    expect(await p.$("#frame .two-column main")).toBeNull();
    expect(await p.$("main article.static-page")).not.toBeNull();

    await p.goto(`${ORIGIN}/2026/09/01/sample-published/`, {
      waitUntil: "networkidle0",
    });

    expect(await p.$$eval("main", (els) => els.length)).toBe(1);
    expect(await p.$$eval("h1", (els) => els.length)).toBe(1);
    expect(await p.$("main article.static-page")).not.toBeNull();
  });

  it("a guest card wears the Guest badge and names its guest", async () => {
    const p = await open();

    const card = await p.$$eval(
      "#components .demo-card-grid article",
      (cards) => {
        const guest = cards.find(
          (c) =>
            c.querySelector(".entry-title")?.textContent.trim() ===
            "Sample post, by a guest",
        );

        return guest
          ? {
              chips: [...guest.querySelectorAll(".corner-badges .chip")].map(
                (c) => c.className,
              ),
              label: guest.querySelector(".badge-guest")?.textContent.trim(),
              author: guest.querySelector(".post-author")?.textContent.trim(),
            }
          : null;
      },
    );

    expect(card).not.toBeNull();
    expect(card?.label).toBe("Guest");
    expect(card?.author).toBe("Sam Rivera");

    /* House order: AI Art, Demo, then Guest, the widest chip row the
       overlap test below meets. */
    expect(card?.chips.map((c) => /badge-(\w+)/.exec(c)?.[1])).toEqual([
      "genai",
      "demo",
      "guest",
    ]);
  });

  /* AuthorBox (owner design 2026-11-21): the credit that closes a guest
     post. The demo shows an ordinary box and a stress box with a long
     unbroken handle and a long bio. */
  it("the author box credits its author with a named link and a bio", async () => {
    const p = await open();

    const box = await p.$$eval("aside.author-box", (boxes) => {
      const first = boxes.at(0);
      if (!first) return null;
      const labelId = first.getAttribute("aria-labelledby") ?? "";

      return {
        name: document
          .getElementById(labelId.split(" ")[0] ?? "")
          ?.textContent.trim(),
        link: first.querySelector(".author-box-name a")?.textContent.trim(),
        href: first.querySelector(".author-box-name a")?.getAttribute("href"),
        bio: first.querySelector(".author-box-bio")?.textContent.trim() ?? "",
      };
    });

    expect(box).not.toBeNull();
    expect(box?.name).toBe("About the author");
    expect(box?.link).toBe("Sam Rivera");
    expect(box?.href).toBe("https://example.com/");
    expect(box?.bio.length).toBeGreaterThan(0);
  });

  /* Each box is a landmark, so its accessible name must be unique on
     the page: the label plus the author's name. */
  it("two author boxes on one page keep distinct accessible names", async () => {
    const p = await open();

    const names = await p.$$eval("aside.author-box", (boxes) =>
      boxes.map((b) =>
        (b.getAttribute("aria-labelledby") ?? "")
          .split(" ")
          .map((id) => {
            const el = document.getElementById(id);
            return el && b.contains(el) ? el.textContent.trim() : "(missing)";
          })
          .join(" "),
      ),
    );

    /* The stress box links a relative path, the blog's own about-page
       shape: url renders exactly as given. */
    expect(
      await p.$$eval(".author-box-name a", (as) =>
        as.map((a) => a.getAttribute("href")),
      ),
    ).toEqual(["https://example.com/", "/"]);

    expect(names).toEqual([
      "About the author Sam Rivera",
      "About the author sam_rivera_with_a_very_long_unbroken_handle_for_wrapping",
    ]);
  });

  it("a long author name and bio wrap inside the box at phone width", async () => {
    const p = await openAt(390, 844);

    try {
      const fit = await p.$$eval("aside.author-box", (boxes) => ({
        boxes: boxes.map((b) => b.scrollWidth <= b.clientWidth),
        page:
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      }));

      expect(fit.boxes).toEqual([true, true]);
      expect(fit.page).toBe(true);
    } finally {
      await closePage(p);
    }
  });

  it("a card's corner badges never overlap its reading-time chip", async () => {
    const p = await open();

    /* 900px is where the three-up card grid is narrowest: the reading
       time plus AI Art, Demo, and Guest no longer fit on one line. */
    for (const width of [900, 1280, 390]) {
      await p.setViewport({ width, height: 900 });

      const read = await p.$$eval(
        "#components .demo-card-grid article",
        (cards) =>
          cards.map((card) => {
            const time = card.querySelector(".reading-time");
            const chips = [...card.querySelectorAll(".corner-badges .chip")];
            if (!time) return { both: false, overlap: false };
            const t = time.getBoundingClientRect();

            return {
              both: chips.length > 0 && t.width > 0,
              overlap: chips.some((chip) => {
                const c = chip.getBoundingClientRect();
                return (
                  c.left < t.right &&
                  t.left < c.right &&
                  c.top < t.bottom &&
                  t.top < c.bottom
                );
              }),
            };
          }),
      );

      /* At least one card carries both a reading time and a badge, or
         no overlap could ever be found. */
      expect(
        read.filter((r) => r.both).length,
        `width ${String(width)}: no card with badges and a reading time`,
      ).toBeGreaterThan(0);

      expect(
        read.map((r) => r.overlap),
        `width ${String(width)}`,
      ).not.toContain(true);
    }
  });

  it("every post card leads to the sample post, which stays out of search", async () => {
    const p = await open();

    const hrefs = await p.$$eval(
      "#components .demo-card-grid .entry-title a",
      (links) => links.map((a) => a.getAttribute("href")),
    );

    expect(hrefs.length).toBeGreaterThan(0);

    for (const href of hrefs) {
      expect(href).toBe("/2026/09/01/sample-published/");
    }

    await p.goto(`${ORIGIN}/2026/09/01/sample-published/`, {
      waitUntil: "networkidle0",
    });

    expect(
      await p.$eval('meta[name="robots"]', (m) => m.getAttribute("content")),
    ).toBe("noindex");

    const sitemap = await (await fetch(`${ORIGIN}/sitemap-0.xml`)).text();
    expect(sitemap).toContain("<loc>");
    expect(sitemap).not.toContain("sample-published");
  });

  it("the TwoColumn demo renders its main column beside a sidebar", async () => {
    const p = await open();
    const demo = await p.$("#frame .two-column");
    expect(demo).not.toBeNull();
    expect(await p.$("#frame .two-column .sidebar .widget")).not.toBeNull();

    const [mainBox, sideBox] = await p.$$eval(
      "#frame .two-column > .site-main, #frame .two-column > .sidebar",
      (els) => els.map((e) => e.getBoundingClientRect().left),
    );

    expect(sideBox).toBeGreaterThan(mainBox);
  });

  it("the ExcerptStart card's text starts after the marker", async () => {
    const p = await open();

    const texts = await p.$$eval(
      "#components .demo-card-grid .post-item",
      (cards) => cards.map((c) => c.textContent),
    );

    expect(texts.some((t) => t.includes("The card text starts here"))).toBe(
      true,
    );

    expect(texts.some((t) => t.includes("A short aside that opens"))).toBe(
      false,
    );
  });

  it("the path player opens with a glyph in its play button and paints both tracks", async () => {
    for (const theme of ["light", "dark"] as const) {
      const p = await open();

      await p.emulateMediaFeatures([
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);

      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      await p.click(".demo-path-player");
      await settleFrames(p);
      expect(await p.$(".pp-plate .pp-play svg")).not.toBeNull();

      expect(
        await p.$eval(".pp-tracks", (c) => (c as HTMLCanvasElement).width),
      ).toBeGreaterThan(0);

      const violations = await runAxe(p);

      expect(
        violations,
        report(`${theme}, path player open`, violations),
      ).toEqual([]);

      await p.close();
      page = undefined;
    }
  }, 120_000);

  /* The raster demo figure links its webp; the lightbox fetches the
     original from data-lb-original once opened, and skips it when the
     browser reports data saver (stubbed here, since headless Chrome
     reports none). */
  it("the lightbox loads the original on open, and not under data saver", async () => {
    for (const saveData of [false, true]) {
      if (!browser) throw new Error("no browser (beforeAll failed)");
      const p = await desktopPage(browser);
      page = p;

      if (saveData) {
        await p.evaluateOnNewDocument(() => {
          Object.defineProperty(navigator, "connection", {
            value: { saveData: true, effectiveType: "4g" },
            configurable: true,
          });
        });
      }

      const requested: string[] = [];

      p.on("request", (r) => {
        requested.push(new URL(r.url()).pathname);
      });

      await isolate(p);
      await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

      const original = await p.$eval(
        "a.lightbox-link[data-lb-original]",
        (a) => a.getAttribute("data-lb-original") ?? "",
      );

      expect(
        requested,
        "the page itself never fetches the original",
      ).not.toContain(original);

      await p.click("a.lightbox-link[data-lb-original]");
      await p.waitForSelector("dialog.lb-dialog[open]");
      await p.waitForNetworkIdle({ idleTime: 300 });

      if (saveData) {
        expect(requested).not.toContain(original);
      } else {
        expect(requested).toContain(original);

        await p.waitForFunction(
          (src) =>
            document.querySelector(".lb-img")?.getAttribute("src") === src,
          {},
          original,
        );
      }

      await p.close();
      page = undefined;
    }
  });

  /* Every straddled label (.boxed-label-straddle) sits centered on
     its box's top rule, in both themes: the label's middle lands on the
     middle of the rule, within half a pixel. */
  it("straddled labels sit centered on their box's top rule", async () => {
    const surfaces: string[] = [];

    for (const theme of ["light", "dark"] as const) {
      const p = await open();

      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      surfaces.push(await surfaceColor(p));

      const offsets = await p.$$eval(".boxed-label-straddle", (labels) =>
        labels
          .filter((l) => l.getClientRects().length > 0)
          .map((l) => {
            const box = l.parentElement;
            if (!box) return [l.className, Number.NaN] as const;
            const b = box.getBoundingClientRect();
            const r = l.getBoundingClientRect();
            const rule = parseFloat(getComputedStyle(box).borderTopWidth);

            return [
              l.className,
              r.top + r.height / 2 - (b.top + rule / 2),
            ] as const;
          }),
      );

      /* EditorNote, Callout, AuthorBox, and the Toc panel all render
         on the index. */
      expect(offsets.length, theme).toBeGreaterThanOrEqual(4);

      for (const [label, off] of offsets) {
        expect(Math.abs(off), `${theme} ${label}`).toBeLessThanOrEqual(0.5);
      }

      await p.close();
      page = undefined;
    }

    expect(surfaces[0], "the theme never changed").not.toBe(surfaces[1]);
  });

  /* The accent tints deepen on hover, which the page-wide axe runs
     never see (they check the resting page). Each tinted box is
     hovered in both themes and axe's contrast rule run on it alone;
     the inline TOC's summary shows only at phone width. */
  it("the accent tints hold AA contrast under the pointer, both themes", async () => {
    const TINTED: [width: "desktop" | "phone", selector: string][] = [
      ["desktop", ".press-box-accent-1"],
      ["desktop", ".press-box-accent-2"],
      ["desktop", ".site-knob > summary"],
      ["phone", ".toc-inline-summary"],
    ];

    for (const theme of ["light", "dark"] as const) {
      for (const [width, selector] of TINTED) {
        const p = width === "phone" ? await openPhone() : await open();

        await p.evaluate((t) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        const el = await p.$(`${selector}:not([hidden])`);
        if (!el) throw new Error(`no ${selector}`);
        await el.scrollIntoView();
        await el.hover();

        /* Read once the box is hovered and two frames agree on its
           colors, whatever easing the page has. */
        await el.evaluate(
          (e) =>
            new Promise<void>((resolve) => {
              let last = "";

              const tick = (): void => {
                const cs = getComputedStyle(e);
                const now = `${cs.color}|${cs.backgroundColor}`;

                if (now === last && e.matches(":hover")) {
                  resolve();
                  return;
                }

                last = now;
                requestAnimationFrame(tick);
              };

              requestAnimationFrame(tick);
            }),
        );

        const results = await new AxePuppeteer(p)
          .include(selector)
          .withRules(["color-contrast"])
          .analyze();

        expect(
          results.violations.flatMap((v) =>
            v.nodes.map((n) => n.failureSummary),
          ),
          `${theme} hovering ${selector}`,
        ).toEqual([]);

        /* axe files a node it cannot measure (a pseudo-element in the
           stack, as on the demo buttons) under incomplete, which would
           pass unchecked. The tint is the box's own opaque ground, so
           its text is measured against it directly as well. */
        const { ink, ground } = await el.evaluate((e) => {
          const cs = getComputedStyle(e);
          return { ink: cs.color, ground: cs.backgroundColor };
        });

        expect(ground, `${theme} ${selector} ground is opaque`).not.toMatch(
          /rgba\(|\/ 0?\.\d/,
        );

        expect(
          contrastRatio(ink, ground),
          `${theme} hovering ${selector}: ${ink} on ${ground}`,
        ).toBeGreaterThanOrEqual(4.5);

        await p.close();
        page = undefined;
      }
    }
  }, 120_000);

  /* The demo turns scrubbing on: the timeline is a slider that the
     keys and a drag both seek, with the site's focus ring. Opened
     paused (reduced motion) so the readout holds still between
     steps. */
  it("the path player's timeline seeks by key and by drag", async () => {
    const p = await open();

    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);

    await p.click(".demo-path-player");
    await settleFrames(p);

    const readout = (): Promise<string> =>
      p.$eval(".pp-readout", (el) => el.textContent);

    const slider = await p.$eval(".pp-timeline", (el) => {
      const cs = getComputedStyle(el);

      return {
        role: el.getAttribute("role"),
        label: el.getAttribute("aria-label"),
        touchAction: cs.touchAction,
        cursor: cs.cursor,
      };
    });

    expect(slider).toEqual({
      role: "slider",
      label: "Timeline",
      touchAction: "none",
      cursor: "pointer",
    });

    await p.focus(".pp-timeline");
    await p.keyboard.press("End");
    await settleFrames(p);
    expect(await readout()).toBe("T+08.0 / 8.0s");

    const ring = await p.$eval(".pp-timeline", (el) => ({
      visible: el.matches(":focus-visible"),
      outline: getComputedStyle(el).outlineStyle,
      valueNow: el.getAttribute("aria-valuenow"),
    }));

    expect(ring).toEqual({ visible: true, outline: "solid", valueNow: "8" });

    await p.keyboard.press("Home");
    await settleFrames(p);
    expect(await readout()).toBe("T+00.0 / 8.0s");

    const box = await (await p.$(".pp-timeline"))?.boundingBox();
    if (!box) throw new Error("no timeline box");
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.up();
    await settleFrames(p);

    const t = Number(/T\+(\d+\.\d)/.exec(await readout())?.[1]);
    expect(t).toBeGreaterThan(3.8);
    expect(t).toBeLessThan(4.2);

    expect(
      await p.$eval(".pp-play", (b) => b.getAttribute("aria-pressed")),
    ).toBe("false");
  });

  /* The frame's geometry, read the same way for the inline pattern and
     the open plate modal: the zone padding as the plate's inset in its
     frame, and the corner box's offsets from the plate's top-right. */
  interface FrameGeometry {
    inset: { top: number; right: number; bottom: number; left: number };
    box: { top: number; right: number; width: number; height: number };
  }

  async function frameGeometry(
    p: Page,
    frameSel: string,
    plateSel: string,
    boxSel: string,
  ): Promise<FrameGeometry> {
    return p.evaluate(
      (f, pl, b) => {
        const frame = document.querySelector(f);
        const plate = document.querySelector(pl);
        const box = document.querySelector(b);

        if (!frame || !plate || !box) {
          throw new Error(`missing ${f} / ${pl} / ${b}`);
        }

        const fr = frame.getBoundingClientRect();
        const pr = plate.getBoundingClientRect();
        const br = box.getBoundingClientRect();
        const r = (n: number): number => Math.round(n);

        return {
          inset: {
            top: r(pr.top - fr.top),
            right: r(fr.right - pr.right),
            bottom: r(fr.bottom - pr.bottom),
            left: r(pr.left - fr.left),
          },
          box: {
            top: r(br.top - pr.top),
            right: r(br.right - pr.right),
            width: r(br.width),
            height: r(br.height),
          },
        };
      },
      frameSel,
      plateSel,
      boxSel,
    );
  }

  it("the plate frame draws four accent corners in both themes", async () => {
    const surfaces: string[] = [];

    for (const theme of ["light", "dark"] as const) {
      const p = await open();

      await p.evaluate((t) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, theme);

      await settleFrames(p);
      surfaces.push(await surfaceColor(p));

      const read = await p.$eval("#components .plate-frame", (frame) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--accent-1)";
        frame.append(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        const cs = getComputedStyle(frame);

        return {
          accent,
          image: cs.backgroundImage,
          size: cs.backgroundSize,
          stroke: getComputedStyle(frame).getPropertyValue("--stroke").trim(),
        };
      });

      /* Four corners, two strokes each, every layer the accent. */
      const layers = [...read.image.matchAll(/linear-gradient\(/g)];
      expect(layers, `${theme}: ${read.image}`).toHaveLength(8);
      const colors = [...read.image.matchAll(/rgba?\([^)]*\)/g)];
      expect(colors).toHaveLength(16);

      for (const color of colors) {
        expect(color[0], theme).toBe(read.accent);
      }

      const sizes = read.size.split(",").map((s) => s.trim());
      expect(sizes).toHaveLength(8);

      for (const size of sizes) {
        const [w, h] = size.split(" ");

        expect([w, h].sort(), `${theme}: ${size}`).toEqual(
          ["22px", read.stroke].sort(),
        );
      }

      await p.close();
      page = undefined;
    }

    expect(surfaces[0], "the theme never changed").not.toBe(surfaces[1]);
  }, 60_000);

  /* Regression (0.15.1): GalleryImage's tile used a scoped class named
     plate-frame, so 0.15.0's global .plate-frame pattern painted accent
     corners and padding onto every gallery tile. A tile is a plain
     outlined image: no corner layers and no padding. */
  it("gallery tiles never pick up the plate frame pattern", async () => {
    const p = await open();
    await settleFrames(p);

    const tiles = await p.$$eval(".gallery-plate > div", (els) =>
      els.map((el) => {
        const cs = getComputedStyle(el);

        return {
          plateFrame: el.classList.contains("plate-frame"),
          image: cs.backgroundImage,
          padding: cs.padding,
        };
      }),
    );

    expect(tiles.length).toBeGreaterThan(0);

    for (const t of tiles) {
      expect(t.plateFrame).toBe(false);
      expect(t.image).toBe("none");
      expect(t.padding).toBe("0px");
    }

    await p.close();
    page = undefined;
  }, 60_000);

  it("the plate frame's corner box opens the sample on the plate modal and Escape puts it back", async () => {
    const p = await open();
    await settleFrames(p);
    await p.click("#components .plate-frame-corner");
    await settleFrames(p);

    const popped = await p.evaluate(() => ({
      open: document.querySelector("dialog[open]")?.getAttribute("aria-label"),
      inModal: !!document.querySelector(
        "dialog[open] .pm-plate [data-plate-frame-content] img",
      ),
      framePopped: !!document.querySelector(
        "#components .plate-frame.is-popped",
      ),
      /* PlateFrame's plateClass and zoneClass reach the modal. */
      plateClass: !!document.querySelector("dialog[open] .pm-plate.demo-plate"),
      zoneClass: !!document.querySelector("dialog[open] .pm-zone.demo-zone"),
    }));

    expect(popped).toEqual({
      open: "Plate frame sample",
      inModal: true,
      framePopped: true,
      plateClass: true,
      zoneClass: true,
    });

    await p.keyboard.press("Escape");
    await settleFrames(p);

    const back = await p.evaluate(() => ({
      open: !!document.querySelector("dialog[open]"),
      inFrame: !!document.querySelector(
        "#components .plate-frame [data-plate-frame-content] img",
      ),
      focus: document.activeElement?.classList.contains("plate-frame-corner"),
    }));

    expect(back).toEqual({ open: false, inFrame: true, focus: true });
    await p.close();
    page = undefined;
  }, 60_000);

  it("the plate frame matches the open plate modal's zone and close box", async () => {
    const p = await open();

    const inline = await frameGeometry(
      p,
      "#components .plate-frame",
      "#components .plate-frame-plate",
      "#components .plate-frame-corner",
    );

    expect(inline.inset).toEqual({ top: 26, right: 30, bottom: 26, left: 30 });

    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);

    await p.click(".demo-path-player");
    await settleFrames(p);

    const modal = await frameGeometry(
      p,
      "dialog[open] .pm-zone",
      "dialog[open] .pm-plate",
      "dialog[open] .pm-close",
    );

    expect(inline.inset).toEqual(modal.inset);
    expect(inline.box).toEqual(modal.box);

    /* The box straddles the plate's top-right corner: its center sits
       within a few px of that corner. */
    expect(Math.abs(inline.box.top + inline.box.height / 2)).toBeLessThan(4);
    expect(Math.abs(inline.box.right - inline.box.width / 2)).toBeLessThan(4);
  });

  it("at phone width the plate frame drops its corners like the modal", async () => {
    const p = await openPhone();

    const inline = await frameGeometry(
      p,
      "#components .plate-frame",
      "#components .plate-frame-plate",
      "#components .plate-frame-corner",
    );

    const image = await p.$eval(
      "#components .plate-frame",
      (f) => getComputedStyle(f).backgroundImage,
    );

    expect(image).toBe("none");
    expect(inline.inset).toEqual({ top: 16, right: 9, bottom: 16, left: 9 });

    await p.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);

    await p.click(".demo-path-player");
    await settleFrames(p);

    const modal = await frameGeometry(
      p,
      "dialog[open] .pm-zone",
      "dialog[open] .pm-plate",
      "dialog[open] .pm-close",
    );

    /* The box moves inside the plate's right edge, as the close box
       does on a phone. */
    expect(inline.box).toEqual(modal.box);
    expect(inline.box.right).toBeLessThan(0);
  });

  it.each([160, 200])(
    "the path player's time box stays in the plate's column at %ipx",
    async (width) => {
      const p = await openPhone();

      await p.setViewport({ width, height: 700 });
      await p.click(".demo-path-player");
      await settleFrames(p);

      const box = await p.$eval("dialog[open] .pp-readout", (el) => {
        const own = el.getBoundingClientRect();
        const column = document.querySelector("dialog[open] .pp-timeline");

        if (!column) throw new Error("no timeline");

        const c = column.getBoundingClientRect();

        return {
          left: own.left - c.left,
          right: c.right - own.right,
          clipped: el.scrollWidth > el.clientWidth,
          overflow: getComputedStyle(el).textOverflow,
        };
      });

      expect(box.left).toBeGreaterThanOrEqual(-0.5);
      expect(box.right).toBeGreaterThanOrEqual(-0.5);
      expect(box.clipped).toBe(true);
      expect(box.overflow).toBe("ellipsis");
    },
  );

  it("typing in a clicked joined field keeps the pointer stamp", async () => {
    const p = await open();

    /* The Subscribe demo's field, not the first match on the page: the
       header's search field comes first in the DOM and is hidden until
       the search box opens, so a click there focuses nothing. */
    await p.click("#components .field-join-input");
    await p.keyboard.type("a");

    expect(await p.evaluate(() => document.documentElement.dataset.focus)).toBe(
      "pointer",
    );
  });

  it("the icon set is wired in the head and every icon resolves", async () => {
    const p = await open();

    const hrefs = await p.$$eval(
      'link[rel="icon"], link[rel="apple-touch-icon"]',
      (els) => els.map((el) => el.getAttribute("href") ?? ""),
    );

    expect(new Set(hrefs)).toEqual(
      new Set(["/favicon.svg", "/favicon-32.png", "/apple-touch-icon.png"]),
    );

    for (const href of hrefs) {
      const status = await p.evaluate(
        async (h: string) => (await fetch(h)).status,
        href,
      );

      expect(status, `${href} did not resolve`).toBe(200);
    }
  }, 30_000);

  it("newTab links open a new tab with noopener and a hidden hint, others do not", async () => {
    const p = await open();

    const flagged = await p.$$eval(
      '.footer-sitemap a[href^="https://www.npmjs.com/package/"], .footer-sitemap a[href^="https://github.com/curthenrichs/half-built-ui"]:not([href*="/blob/"])',
      (els) =>
        els.map((a) => ({
          target: a.getAttribute("target"),
          rel: a.getAttribute("rel"),
          hint: a.querySelector(".screen-reader-text")?.textContent ?? "",
        })),
    );

    expect(flagged.length).toBe(4);

    for (const l of flagged) {
      expect(l.target).toBe("_blank");
      expect(l.rel).toBe("noopener");
      expect(l.hint.trim()).toBe("(opens in a new tab)");
    }

    const plain = await p.$$eval(
      '#primary-menu a, .footer-sitemap a[href^="/"]',
      (els) =>
        els.map((a) => [a.getAttribute("target"), a.getAttribute("rel")]),
    );

    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every(([t, r]) => t === null && r === null)).toBe(true);
  }, 30_000);

  it("jumping to a section marks that same section in the toc", async () => {
    const p = await open();

    /* The anchor puts the target's top at the viewport top, above the
       scroll-spy band, so before the 2026-09-06 fix a short section
       (Frame) handed the highlight to the next one down. */
    for (const section of SECTIONS) {
      await p.evaluate((id: string) => {
        location.hash = "";
        location.hash = id;
      }, section.id);

      await p.waitForFunction(
        (title: string) =>
          document.querySelector('[data-toc] a[aria-current="true"]')
            ?.textContent === title,
        { timeout: 5000 },
        section.title,
      );
    }
  }, 60_000);

  it("the toc's list never scrolls a keyboard-focused link out of view", async () => {
    const p = await open();

    await p.setViewport({ width: 1440, height: 600 });

    /* Tab, so the focus is the keyboard's, from the link before. */
    await p.focus('[data-toc] a[href="#media"]');
    await p.keyboard.press("Tab");

    const read = () =>
      p.evaluate(() => {
        const list = document.querySelector(".toc-panel .toc-links");
        const link = document.activeElement;

        if (!list || !link) throw new Error("no focused link");

        const l = list.getBoundingClientRect();
        const a = link.getBoundingClientRect();

        return {
          href: link.getAttribute("href"),
          current: list.querySelector("[aria-current]")?.getAttribute("href"),
          inside: a.top >= l.top - 1 && a.bottom <= l.bottom + 1,
        };
      });

    /* Headings cross the line, so the island marks a new section twice. */
    for (const id of ["colors", "motion"]) {
      await p.evaluate((target) => {
        document
          .getElementById(target)
          ?.scrollIntoView({ behavior: "instant" });
      }, id);

      await settleFrames(p);

      const at = await read();

      expect(at.href).toBe("#navigation");
      expect(at.current).not.toBe("#philosophy");
      expect(at.inside, `${id}: ${JSON.stringify(at)}`).toBe(true);
    }
  });

  /* Read against the rule the island opens with: the last heading at or
     above 45% of the window. Small steps are a wheel or a drag; the
     large one skips whole sections between frames. */
  it.each([
    ["down", 40],
    ["up", 40],
    ["down", 700],
    ["up", 700],
  ])(
    "scrolling %s by %ipx a frame keeps the toc on the section in view",
    async (direction, step) => {
      const p = await open();

      const samples = await p.evaluate(
        async (dir, by) => {
          const frame = () =>
            new Promise((done) => {
              requestAnimationFrame(done);
            });

          const ids = [...document.querySelectorAll("[data-toc] a")].map(
            (a) => a.getAttribute("href")?.slice(1) ?? "",
          );

          const inView = (): string => {
            let at = ids[0];

            for (const id of ids) {
              const top = document.getElementById(id)?.getBoundingClientRect();

              if (top && top.top <= window.innerHeight * 0.45) at = id;
            }

            return at;
          };

          const end =
            document.documentElement.scrollHeight - window.innerHeight;

          const seen: { y: number; shown: string; inView: string }[] = [];

          const go = (top: number) => {
            window.scrollTo({ top, behavior: "instant" });
          };

          let y = dir === "down" ? 0 : end;

          go(y);

          for (let i = 0; i < 10; i++) await frame();

          let sinceSample = 0;

          while (dir === "down" ? y < end : y > 0) {
            y += dir === "down" ? by : -by;
            go(y);
            await frame();
            sinceSample += by;

            if (sinceSample < 700) continue;

            sinceSample = 0;

            for (let i = 0; i < 4; i++) await frame();

            seen.push({
              y,
              shown:
                document
                  .querySelector("[data-toc] [aria-current]")
                  ?.getAttribute("href")
                  ?.slice(1) ?? "",
              inView: inView(),
            });
          }

          return seen;
        },
        direction,
        step,
      );

      expect(new Set(samples.map((s) => s.inView)).size).toBeGreaterThan(8);
      expect(samples.filter((s) => s.shown !== s.inView)).toEqual([]);
    },
    60_000,
  );

  it("the footer renders the served fixture, not the live document", async () => {
    const p = await open();

    await p.waitForFunction(() => {
      const el = document.querySelector("footer [data-ecosystem]");
      /* Same two-type-worlds note as palette-editor.ts's copy handler:
         strict DOM sees string | null, the lint project sees string. */

      return (el?.textContent ?? "").includes("Sample Alpha");
    });

    const labels = await p.$$eval("footer [data-ecosystem] li", (els) =>
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      els.map((el) => el.textContent?.trim() ?? ""),
    );

    expect(labels).toContain("Sample UI");
    expect(labels).toContain("Sample Alpha");
  });

  it("the footer's ecosystem list carries the island's hook and the baseline", async () => {
    const p = await open({ ecosystem: "abort" });
    /* The hook is what mountEcosystem finds. The baseline is what
       renders with JavaScript off forever, and what stands whenever
       the endpoint cannot be reached: this site plus a pointer home
       to the blog.

       The endpoint is blocked rather than fetched (open()'s abort
       mode). Since it went live the island would otherwise replace
       this list with the real document, making the assertion depend
       on a third-party host being up and on the contents of a file in
       another repo. Blocking it tests the fallback path, which is the
       load-bearing promise, and keeps the suite hermetic. The
       fetch-and-replace path is covered against the fixture in the
       test below. */

    /* The island tries three times (the first fetch, then retries at
       about 400ms and 1200ms plus jitter) before it falls back, so wait
       for the third abort, then for the baseline list. */
    await ecosystemAborted(3);

    /* Same two-type-worlds note as palette-editor.ts's copy handler:
       strict DOM sees string | null, the lint project sees string. */
    await p.waitForFunction(() => {
      const nodes = [
        ...document.querySelectorAll("footer [data-ecosystem] li"),
      ];

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      const items = nodes.map((el) => el.textContent?.trim() ?? "");

      return (
        items.length === 2 &&
        items[0] === "half-built-ui" &&
        items[1] === "Half-Built Robots"
      );
    });

    const list = await p.$("footer [data-ecosystem]");
    expect(list, "the footer has no data-ecosystem hook").not.toBeNull();

    /* Same two-type-worlds note as palette-editor.ts's copy handler:
       strict DOM sees string | null, the lint project sees string. */
    const items = await p.$$eval("footer [data-ecosystem] li", (els) =>
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      els.map((el) => el.textContent?.trim() ?? ""),
    );

    expect(items).toEqual(["half-built-ui", "Half-Built Robots"]);

    const self = await p.$$eval(
      "footer [data-ecosystem] .footer-sitemap-self",
      (els) =>
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        els.map((el) => el.textContent?.trim() ?? ""),
    );

    expect(self).toEqual(["half-built-ui"]);
  }, 30_000);

  it("the swapped ecosystem list keeps the footer's own styling", async () => {
    /* The complement to the test above. That one blocks the endpoint
       and checks the baseline; this one serves the fixture (open()'s
       default mode) and checks what the island builds, so neither
       touches the network.

       Computed styles, not classes: 0.3.0 shipped an island whose
       markup and classes were correct and whose rendering was not,
       because Astro scopes Footer.astro's rules to a data-astro-cid
       attribute that createElement nodes never carried. Asserting the
       class would have passed straight through the bug. */
    const p = await open();

    await p.waitForFunction(() => {
      const el = document.querySelector("footer [data-ecosystem]");
      /* Same two-type-worlds note as the baseline test above: strict
         DOM sees string | null, the lint project sees string. */

      return (el?.textContent ?? "").includes("Sample Gamma");
    });

    const rendered = await p.$$eval("footer [data-ecosystem] li > *", (els) =>
      els.map((el) => {
        const cs = getComputedStyle(el);
        /* Same two-type-worlds note as the baseline test above: strict
           DOM sees string | null, the lint project sees string. */

        return {
          text: (el.textContent || "").trim(),
          weight: cs.fontWeight,
          opacity: cs.opacity,
          deco: cs.textDecorationLine,
        };
      }),
    );

    /* The fixture's own family sorts first (self is "ui"), then the
       other family, each ascending by priority: ui, alpha, beta, gamma. */
    expect(rendered.map((r) => r.text)).toEqual([
      "Sample UI",
      "Sample Alpha",
      "Sample Beta",
      "Sample Gamma",
    ]);

    /* You are here, so bold. */
    expect(rendered[0].weight).toBe("700");
    /* The link keeps the footer's underline-on-hover treatment rather
       than falling back to the browser's default underline. */
    expect(rendered[1].deco).toBe("none");
    /* Undeployed, so dimmed. */
    expect(Number(rendered[2].opacity)).toBeLessThan(1);
    expect(rendered[3].deco).toBe("none");
  }, 30_000);

  it("the toc renders one link per section and every href target exists", async () => {
    const p = await open();

    const hrefs = await p.$$eval("[data-toc] a", (els) =>
      els.map((el) => el.getAttribute("href") ?? ""),
    );

    /* The sections, with Components' groups nested under it. */
    const ids = SECTION_TOC.flatMap((s) => [
      s.id,
      ...s.children.map((c) => c.id),
    ]);

    expect(hrefs).toEqual(ids.map((id) => `#${id}`));

    const missing = await p.evaluate(
      (all: string[]) =>
        all.filter((id) => document.getElementById(id) === null),
      ids,
    );

    expect(
      missing,
      `toc targets missing from the page: ${missing.join(", ")}`,
    ).toEqual([]);
  }, 30_000);

  it.each(["light", "dark"])(
    "boxes that scroll inside the page wear the thin %s scrollbar, the page and its modals keep their own",
    async (theme) => {
      const p = await open();

      const got = await p.evaluate((t) => {
        document.documentElement.dataset.theme = t;

        const color = (name: string): string => {
          const probe = document.createElement("i");

          probe.style.color = `var(${name})`;
          document.body.append(probe);

          const c = getComputedStyle(probe).color;

          probe.remove();

          return c;
        };

        const page = `${color("--ink-muted")} ${color("--band")}`;
        const code = `${color("--code-token-comment")} ${color("--code-line")}`;

        /* A modal as its scripts build it, with a scroller inside. */
        const dialog = document.createElement("dialog");
        const inner = document.createElement("div");

        dialog.className = "pm-dialog";
        dialog.append(inner);
        document.body.append(dialog);

        const bar = (el: Element | null) => {
          if (!el) throw new Error("missing scroller");

          const s = getComputedStyle(el);

          return `${s.scrollbarWidth} ${s.scrollbarColor}`;
        };

        const q = (sel: string) => bar(document.querySelector(sel));

        const result = {
          page: ["html", "body"].map(q),
          modal: bar(dialog),
          inner: bar(inner),
          boxes: [
            ".toc-panel .toc-links",
            ".table-scroll",
            ".site-toolbar-scroll",
          ].map(q),
          code: ["pre.astro-code", ".site-toolbar-css"].map(q),
          want: { page: `thin ${page}`, code: `thin ${code}` },
        };

        dialog.remove();

        return result;
      }, theme);

      expect(got.page).toEqual(["auto auto", "auto auto"]);
      expect(got.modal).toBe("auto auto");
      expect(got.inner).toBe(got.want.page);
      expect(new Set(got.boxes)).toEqual(new Set([got.want.page]));
      expect(new Set(got.code)).toEqual(new Set([got.want.code]));
    },
  );

  it("the toc's list scrolls to keep the current link in view, and the page stays put", async () => {
    const p = await open();

    await p.setViewport({ width: 1440, height: 600 });

    for (const id of ["navigation", "colors"]) {
      await p.evaluate((target) => {
        window.location.hash = target;
      }, id);

      await settleFrames(p);

      const at = await p.evaluate((target) => {
        const list = document.querySelector(".toc-panel .toc-links");
        const link = list?.querySelector("[aria-current]");

        if (!list || !link) throw new Error("no current link");

        const l = list.getBoundingClientRect();
        const a = link.getBoundingClientRect();

        return {
          href: link.getAttribute("href"),
          above: l.top - a.top,
          below: a.bottom - l.bottom,
          heading: document.getElementById(target)?.getBoundingClientRect().top,
        };
      }, id);

      expect(at.href).toBe(`#${id}`);
      expect(at.above).toBeLessThanOrEqual(1);
      expect(at.below).toBeLessThanOrEqual(1);
      expect(at.heading).toBeLessThan(600);
      expect(at.heading).toBeGreaterThanOrEqual(-1);
    }
  });

  /* The package Toc: the panel form in the rail under the
     Palette knob above the tablet break, the inline disclosure under
     the title at and below it (owner, 2026-11-21: the gutter strip was
     rejected). These pages also turn smooth scrolling off, so a jump
     lands before the next read. */
  async function openAt(
    width: number,
    height: number,
    options: { javascript?: boolean } = {},
  ): Promise<Page> {
    if (!browser) throw new Error("no browser (beforeAll failed)");

    const p =
      width <= 390
        ? await phonePage(browser, width, height)
        : await desktopPage(browser, width, height);

    page = p;
    if (options.javascript === false) await p.setJavaScriptEnabled(false);
    await isolate(p);
    await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    await stopMotion(p);

    return p;
  }

  async function closePage(p: Page): Promise<void> {
    await p.close();
    page = undefined;
  }

  /* Which form renders: a display: none ancestor leaves no box. */
  const shownForms = (p: Page): Promise<{ panel: boolean; inline: boolean }> =>
    p.evaluate(() => {
      const panel = document.querySelector("[data-toc]");
      const inline = document.querySelector("details.toc-inline");
      return {
        panel: panel !== null && panel.getClientRects().length > 0,
        inline: inline !== null && inline.getClientRects().length > 0,
      };
    });

  it("above the tablet break the toc is the panel in the rail, under the palette", async () => {
    for (const [width, height] of [
      [1025, 800],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      const p = await openAt(width, height);

      expect(await shownForms(p), `${String(width)}px`).toEqual({
        panel: true,
        inline: false,
      });

      const place = await p.evaluate(() => {
        const panel = document.querySelector("[data-toc]");
        const knob = document.querySelector(".site-knob > summary");
        const column = document.querySelector("article.static-page");
        if (!panel || !knob || !column) return null;
        const r = panel.getBoundingClientRect();
        const k = knob.getBoundingClientRect();

        /* The label straddles the box's top rule, so it reaches about
           10px above the box. */
        const label = panel
          .querySelector(".toc-label")
          ?.getBoundingClientRect();

        return {
          inRail: panel.closest(".site-rail") !== null,
          belowKnob: (label?.top ?? r.top) >= k.bottom,
          clearOfColumn: r.right <= column.getBoundingClientRect().left,
        };
      });

      expect(place, `${String(width)}px`).toEqual({
        inRail: true,
        belowKnob: true,
        clearOfColumn: true,
      });

      await closePage(p);
    }
  }, 60_000);

  it("at and below the tablet break the toc is the inline disclosure under the title", async () => {
    for (const [width, height] of [
      [1024, 800],
      [768, 1024],
      [390, 664],
    ] as const) {
      const p = await openAt(width, height);

      expect(await shownForms(p), `${String(width)}px`).toEqual({
        panel: false,
        inline: true,
      });

      const place = await p.evaluate(() => {
        const inline = document.querySelector("details.toc-inline");
        const article = inline?.closest("article");
        const h1 = article?.querySelector("h1");
        const section = article?.querySelector("section");
        if (!inline || !article || !h1 || !section) return null;
        const r = inline.getBoundingClientRect();
        const a = article.getBoundingClientRect();
        const cs = getComputedStyle(article);
        return {
          belowTitle: r.top >= h1.getBoundingClientRect().bottom,
          aboveFirstSection: r.bottom <= section.getBoundingClientRect().top,
          insideColumn:
            r.left >= a.left + parseFloat(cs.paddingLeft) - 1 &&
            r.right <= a.right - parseFloat(cs.paddingRight) + 1,
        };
      });

      /* Classes are the hooks; the old script hook is gone (final
         review 2026-11-21). */
      expect(await p.$("[data-toc-inline]"), `${String(width)}px`).toBeNull();

      expect(place, `${String(width)}px`).toEqual({
        belowTitle: true,
        aboveFirstSection: true,
        insideColumn: true,
      });

      await closePage(p);
    }
  }, 60_000);

  it("the two forms carry distinct landmark names", async () => {
    const p = await openAt(1440, 900);

    const names = await p.$$eval("nav", (els) =>
      els
        .filter((el) => el.querySelector(".toc-links"))
        .map((el) => el.getAttribute("aria-label")),
    );

    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  }, 30_000);

  it("the toc covers nothing at any width", async () => {
    /* The first build's tab overlapped the column's edge below about
       1410px, and the demo's palette knob painted over it between the
       tablet break and about 1410px (owner review 2026-11-18). */
    const tops = { top: 0, middle: 1500, bottom: Number.MAX_SAFE_INTEGER };

    for (const width of [390, 768, 1024, 1100, 1440, 1920]) {
      const p = await openAt(width, 800);

      for (const at of ["top", "middle", "bottom"] as const) {
        const result = await p.evaluate((top: number) => {
          window.scrollTo({ top, behavior: "instant" });
          const panel = document.querySelector("[data-toc]");
          const column = document.querySelector("article.static-page");
          if (!panel || !column) return "markup missing";

          if (panel.getClientRects().length > 0) {
            const r = panel.getBoundingClientRect();
            const c = column.getBoundingClientRect();

            if (r.right > c.left || r.left < 0) {
              return `panel spans ${String(r.left)}..${String(r.right)} against the article at ${String(c.left)}`;
            }
          }

          const knob = document.querySelector(".site-knob > summary");
          if (!knob) return "knob missing";
          const k = knob.getBoundingClientRect();
          const x = k.left + k.width / 2;
          const y = k.top + k.height / 2;
          if (y < 0 || y > window.innerHeight) return "ok";
          const hit = document.elementFromPoint(x, y);
          return hit !== null && knob.contains(hit)
            ? "ok"
            : `something paints over the knob: ${hit?.className ?? "nothing"}`;
        }, tops[at]);

        expect(result, `${String(width)}px, ${at}`).toBe("ok");
      }

      await closePage(p);
    }
  }, 120_000);

  it("every toc link is at least 24px tall", async () => {
    for (const [width, height, list] of [
      [1920, 1080, "[data-toc]"],
      [390, 664, "details.toc-inline"],
    ] as const) {
      const p = await openAt(width, height);

      if (list === "details.toc-inline") {
        await p.click("details.toc-inline > summary");

        const summary = await p.$eval(
          "details.toc-inline > summary",
          (el) => el.getBoundingClientRect().height,
        );

        expect(summary).toBeGreaterThanOrEqual(24);
      }

      const heights = await p.$$eval(`${list} .toc-links a`, (els) =>
        els.map((a) => a.getBoundingClientRect().height),
      );

      expect(heights.length).toBeGreaterThan(0);

      expect(Math.min(...heights), `${String(width)}px`).toBeGreaterThanOrEqual(
        24,
      );

      await closePage(p);
    }
  }, 60_000);

  it("a long toc scrolls inside the panel and the panel fits the viewport", async () => {
    const p = await openAt(1440, 700);

    const result = await p.evaluate(() => {
      const list = document.querySelector("[data-toc] .toc-links");
      const panel = document.querySelector("[data-toc]");
      if (!list || !panel) return null;

      for (let i = 0; i < 30; i++) {
        list.insertAdjacentHTML(
          "beforeend",
          `<li><a href="#intro">Extra ${String(i)}</a></li>`,
        );
      }

      /* Past the page top, where the sticky rail has stuck at 2rem. */
      window.scrollTo({ top: 1000, behavior: "instant" });
      const last = list.querySelector("li:last-child a");
      last?.scrollIntoView({ block: "nearest", behavior: "instant" });
      const l = last?.getBoundingClientRect();
      const r = panel.getBoundingClientRect();
      return {
        scrolls: list.scrollHeight > list.clientHeight,
        inside:
          l !== undefined && l.top >= r.top - 1 && l.bottom <= r.bottom + 1,
        fitsViewport: r.bottom <= window.innerHeight,
      };
    });

    expect(result).toEqual({ scrolls: true, inside: true, fitsViewport: true });
  }, 30_000);

  it("the rail panel fits a short viewport whatever the knob's height", async () => {
    /* Final review 2026-11-21: the panel's cap was the viewport less a
       hand-summed knob height, so a taller knob (larger root text, a
       restyle) pushed the panel's bottom below the fold. */
    const p = await openAt(1440, 600);

    await p.addStyleTag({
      content: ".site-knob > summary { padding-block: 40px !important; }",
    });

    const result = await p.evaluate(() => {
      const list = document.querySelector("[data-toc] .toc-links");
      const panel = document.querySelector("[data-toc]");
      if (!list || !panel) return null;

      for (let i = 0; i < 30; i++) {
        list.insertAdjacentHTML(
          "beforeend",
          `<li><a href="#intro">Extra ${String(i)}</a></li>`,
        );
      }

      window.scrollTo({ top: 1000, behavior: "instant" });
      return {
        scrolls: list.scrollHeight > list.clientHeight,
        fitsViewport:
          panel.getBoundingClientRect().bottom <= window.innerHeight,
      };
    });

    expect(result).toEqual({ scrolls: true, fitsViewport: true });
  }, 30_000);

  it("the disclosure's name is its label and count, not its marker", async () => {
    const p = await openAt(390, 664);
    const summary = await p.$("details.toc-inline > summary");
    if (!summary) throw new Error("no summary");

    const closed = await p.accessibility.snapshot({ root: summary });
    await summary.click();
    const opened = await p.accessibility.snapshot({ root: summary });

    expect(closed?.name).toBe("Sections (5)");
    expect(opened?.name).toBe("Sections (5)");
  }, 30_000);

  it("the inline disclosure opens and jumps", async () => {
    const p = await openAt(390, 664);

    await p.click("details.toc-inline > summary");

    expect(
      await p.$eval("details.toc-inline", (el) => el.hasAttribute("open")),
    ).toBe(true);

    await p.click('details.toc-inline a[href="#cards"]');

    await p.waitForFunction(() => location.hash === "#cards", {
      timeout: 5000,
    });

    const landed = await p.evaluate(() => {
      const target = document.getElementById("cards");
      return {
        top: target ? Math.round(target.getBoundingClientRect().top) : null,
        open:
          document.querySelector("details.toc-inline")?.hasAttribute("open") ??
          false,
      };
    });

    expect(landed.top).not.toBeNull();
    expect(landed.top).toBeGreaterThanOrEqual(-1);
    expect(landed.top).toBeLessThanOrEqual(80);
    expect(landed.open).toBe(true);
  }, 30_000);

  it("without JavaScript each width still shows its one form, unmarked", async () => {
    for (const [width, height, expected] of [
      [1920, 1080, { panel: true, inline: false }],
      [390, 664, { panel: false, inline: true }],
    ] as const) {
      const p = await openAt(width, height, { javascript: false });

      expect(await shownForms(p), `${String(width)}px`).toEqual(expected);

      expect(
        await p.$$eval("[data-toc] [aria-current]", (els) => els.length),
      ).toBe(0);

      await closePage(p);
    }
  }, 60_000);

  it("the fixed corner knob never covers the footer's links", async () => {
    /* At the tablet break and below the rail is a fixed corner knob
       (site.css), so nothing in flow makes room for it. Before the
       2026-09-09 fix the footer's last links sat under it: Portfolio
       and Okos Polip at phone widths, the Site group's Components and
       CSS at tablet widths, where the sitemap's leftmost column starts
       inside the knob's span. Every collapsible group is opened
       first so the longest possible footer is what has to clear, and
       the knob's own panel stays closed: an open panel covering the
       page is the design, the closed knob covering it is the bug. */
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const b = browser;

    const viewports: { name: string; open: () => Promise<Page> }[] = [
      { name: "phone", open: () => phonePage(b) },
      { name: "tablet", open: () => desktopPage(b, 900, 800) },
    ];

    for (const viewport of viewports) {
      const p = await viewport.open();
      page = p;
      await isolate(p);
      await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

      const covered = await p.evaluate(() => {
        document
          .querySelectorAll(".footer-sitemap-collapsible")
          .forEach((d) => {
            d.setAttribute("open", "");
          });

        /* Instant, not the reset's smooth scroll: a smooth scrollTo
           animates, and the rects read next would still describe the
           page top. */
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "instant",
        });

        const rail = document.querySelector(".site-rail");

        if (!rail || getComputedStyle(rail).position !== "fixed") {
          return ["(no fixed rail at this width)"];
        }

        const r = rail.getBoundingClientRect();
        return (
          [
            ...document.querySelectorAll(
              ".footer-sitemap a, .footer-sitemap span, .footer-sitemap h2",
            ),
          ]
            .filter((el) => {
              const b = el.getBoundingClientRect();
              return (
                b.width > 0 &&
                b.left < r.right &&
                b.right > r.left &&
                b.top < r.bottom &&
                b.bottom > r.top
              );
            })
            /* Same two-type-worlds note as palette-editor.ts's copy
             handler: strict DOM sees string | null, the lint project
             sees string. */
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            .map((el) => el.textContent?.trim() ?? "")
        );
      });

      expect(
        covered,
        `${viewport.name}: footer text under the corner knob`,
      ).toEqual([]);

      await p.close();
      page = undefined;
    }
  }, 30_000);

  /* Every overlay the demo opens is topmost over what it covers
     (2026-11-21). The palette panel once painted under the rail's
     TOC panel: both were z-index: auto inside the rail's stacking
     context, so DOM order decided. Each test opens the overlay the way
     a user does, then samples a 4x4 grid inside its box, inset from the
     edges, and asks elementFromPoint who is there. A test also asserts
     that the overlay really overlaps the thing it could lose to, so it
     cannot pass by never meeting it. */
  const coversItself = (
    p: Page,
    selector: string,
    skip?: string,
  ): Promise<string[]> =>
    p.evaluate(
      (sel: string, skipSel: string | null) => {
        const overlay = document.querySelector(sel);
        if (!overlay) return [`${sel}: not found`];

        /* Clamped to the viewport: elementFromPoint answers null off
           screen, which says nothing about stacking. */
        const full = overlay.getBoundingClientRect();

        const r = {
          left: Math.max(full.left, 0),
          top: Math.max(full.top, 0),
          width:
            Math.min(full.right, window.innerWidth) - Math.max(full.left, 0),
          height:
            Math.min(full.bottom, window.innerHeight) - Math.max(full.top, 0),
        };

        const skipped = skipSel
          ? [...document.querySelectorAll(skipSel)].map((el) =>
              el.getBoundingClientRect(),
            )
          : [];

        const inset = 6;
        const misses: string[] = [];

        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 4; j++) {
            const x = r.left + inset + ((r.width - 2 * inset) * i) / 3;
            const y = r.top + inset + ((r.height - 2 * inset) * j) / 3;

            if (
              skipped.some(
                (s) =>
                  x >= s.left && x <= s.right && y >= s.top && y <= s.bottom,
              )
            ) {
              continue;
            }

            const hit = document.elementFromPoint(x, y);

            if (!hit || !overlay.contains(hit)) {
              misses.push(
                `(${String(Math.round(x))},${String(Math.round(y))}) hits ${
                  hit ? hit.tagName.toLowerCase() : "nothing"
                }.${hit ? (hit.getAttribute("class") ?? "") : ""}`,
              );
            }
          }
        }

        return misses;
      },
      selector,
      skip ?? null,
    );

  const boxesOverlap = (p: Page, a: string, b: string): Promise<boolean> =>
    p.evaluate(
      (selA: string, selB: string) => {
        const ea = document.querySelector(selA);
        const eb = document.querySelector(selB);

        if (!ea || !eb) return false;

        const ra = ea.getBoundingClientRect();
        const rb = eb.getBoundingClientRect();

        return (
          ra.left < rb.right &&
          ra.right > rb.left &&
          ra.top < rb.bottom &&
          ra.bottom > rb.top
        );
      },
      a,
      b,
    );

  /* The grid can step over a small neighbor (the corner knob is 40px
     under a menu hundreds wide), so the shared region gets its own
     probes: the center of the intersection of the two boxes. */
  const coversShared = (
    p: Page,
    overlaySel: string,
    otherSel: string,
  ): Promise<string> =>
    p.evaluate(
      (selA: string, selB: string) => {
        const overlay = document.querySelector(selA);
        const other = document.querySelector(selB);

        if (!overlay || !other) return "missing";

        const a = overlay.getBoundingClientRect();
        const b = other.getBoundingClientRect();

        const x =
          (Math.max(a.left, b.left, 0) +
            Math.min(a.right, b.right, window.innerWidth)) /
          2;

        const y =
          (Math.max(a.top, b.top, 0) +
            Math.min(a.bottom, b.bottom, window.innerHeight)) /
          2;

        const hit = document.elementFromPoint(x, y);

        return hit && overlay.contains(hit)
          ? ""
          : `(${String(Math.round(x))},${String(Math.round(y))}) hits ${
              hit ? hit.tagName.toLowerCase() : "nothing"
            }`;
      },
      overlaySel,
      otherSel,
    );

  it("the open palette panel is on top at 1440, over the rail toc panel", async () => {
    const p = await openAt(1440, 900);

    await p.click(".site-knob > summary");

    expect(
      await boxesOverlap(p, ".site-toolbar-body", ".toc-panel"),
      "the panel must reach the toc panel or this proves nothing",
    ).toBe(true);

    expect(
      await coversItself(p, ".site-toolbar-body", ".site-toolbar-close"),
    ).toEqual([]);

    await closePage(p);
  }, 30_000);

  it("the open palette panel is on top at the tablet corner and the phone", async () => {
    for (const [width, height] of [
      [1024, 800],
      [390, 844],
    ] as const) {
      const p = await openAt(width, height);

      await p.click(".site-knob > summary");

      /* At these widths the knob is a fixed corner control and the
         panel opens up over the page content; no positioned sibling
         shares its stacking context, so this is a regression guard
         that the panel stays over the page it covers. */
      expect(
        await boxesOverlap(p, ".site-toolbar-body", "main"),
        `${String(width)}px: the panel must sit over page content`,
      ).toBe(true);

      expect(
        await coversItself(p, ".site-toolbar-body", ".site-toolbar-close"),
        `${String(width)}px`,
      ).toEqual([]);

      await closePage(p);
    }
  }, 60_000);

  it("the open mobile menu is on top of the corner knob", async () => {
    const p = await openAt(390, 480);

    await p.click(".menu-toggle");

    expect(
      await boxesOverlap(p, "#primary-menu", ".site-rail"),
      "the open menu must reach the fixed knob or this proves nothing",
    ).toBe(true);

    expect(await coversItself(p, "#primary-menu")).toEqual([]);
    expect(await coversShared(p, "#primary-menu", ".site-rail")).toBe("");

    await closePage(p);
  }, 30_000);

  /* The search flyout drops from the header's magnifier at its own rung
     (--z-search-flyout). At a short phone viewport it reaches the
     fixed corner knob, the one fixed layer it can meet. */
  const openSearch = async (p: Page): Promise<void> => {
    await p.click(".navigation-search-icon");

    await p.waitForFunction(() => {
      const f = document.querySelector(".navigation-search-form");
      return f !== null && getComputedStyle(f).opacity === "1";
    });
  };

  it("the open search flyout is on top", async () => {
    for (const [width, height] of [
      [1440, 900],
      [1024, 800],
    ] as const) {
      const p = await openAt(width, height);

      try {
        await openSearch(p);

        expect(
          await coversItself(p, ".navigation-search-form"),
          `${String(width)}px`,
        ).toEqual([]);
      } finally {
        await closePage(p);
      }
    }

    const p = await openAt(390, 400);

    try {
      await openSearch(p);

      expect(
        await boxesOverlap(p, ".navigation-search-form", ".site-rail"),
        "the open flyout must reach the fixed knob or this proves nothing",
      ).toBe(true);

      expect(await coversItself(p, ".navigation-search-form")).toEqual([]);

      expect(
        await coversShared(p, ".navigation-search-form", ".site-rail"),
      ).toBe("");
    } finally {
      await closePage(p);
    }
  }, 60_000);

  /* The center of one element lands inside another: a single probe
     where the grid would step over a small target. */
  const centerLandsIn = (
    p: Page,
    probeSel: string,
    insideSel: string,
  ): Promise<string> =>
    p.evaluate(
      (probe: string, inside: string) => {
        const target = document.querySelector(probe);
        const host = document.querySelector(inside);

        if (!target || !host) return `missing ${!target ? probe : inside}`;

        const r = target.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);

        return hit && host.contains(hit)
          ? ""
          : `(${String(Math.round(x))},${String(Math.round(y))}) hits ${
              hit ? hit.tagName.toLowerCase() : "nothing"
            }.${hit ? (hit.getAttribute("class") ?? "") : ""}`;
      },
      probeSel,
      insideSel,
    );

  it("the open palette's corner X and the panel over the Sections label are hit where they paint", async () => {
    const p = await openAt(1440, 900);

    await p.click(".site-knob > summary");

    /* The X straddles the panel's corner, so the grid skips it; it
       still has to take its own clicks. */
    expect(
      await centerLandsIn(p, ".site-toolbar-close", ".site-toolbar-close"),
    ).toBe("");

    /* The Sections label straddles the toc panel's top rule, right
       where the open palette panel comes down over it. */
    expect(
      await boxesOverlap(p, ".site-toolbar-body", ".toc-panel .toc-label"),
      "the panel must cover the Sections label or this proves nothing",
    ).toBe(true);

    expect(
      await centerLandsIn(p, ".toc-panel .toc-label", ".site-toolbar-body"),
    ).toBe("");

    await closePage(p);
  }, 30_000);

  it("the open popout is on top at desktop, anchored on the ladder", async () => {
    /* Above phone width popout.ts opens its dialog with show(): not
       modal, so it is not in the top layer and holds its place by
       --z-popout alone, over the table it drops across. */
    const p = await openAt(1440, 900);

    await p.click("#demo-popout-2");

    expect(
      await p.$eval("dialog.popout", (el) => ({
        open: el.open,
        modal: el.matches(":modal"),
      })),
      "the popout did not open anchored",
    ).toEqual({ open: true, modal: false });

    expect(
      await boxesOverlap(
        p,
        "dialog.popout",
        "section.table-scroll[aria-label='Popout demo'] table",
      ),
      "the popout must drop over the table or this proves nothing",
    ).toBe(true);

    expect(await coversItself(p, "dialog.popout")).toEqual([]);

    expect(
      await coversShared(
        p,
        "dialog.popout",
        "section.table-scroll[aria-label='Popout demo'] table",
      ),
    ).toBe("");

    await closePage(p);
  }, 30_000);

  it("the open popout's phone sheet is on top at 390", async () => {
    /* At phone width the same dialog opens with showModal() as a
       bottom sheet in the top layer, outside the ladder. */
    const p = await openAt(390, 844);

    await p.$eval("#demo-popout-2", (el) => {
      el.scrollIntoView({ block: "center" });
    });

    await p.click("#demo-popout-2");

    expect(
      await p.$eval("dialog.popout", (el) => ({
        open: el.open,
        modal: el.matches(":modal"),
      })),
      "the popout did not open as the sheet",
    ).toEqual({ open: true, modal: true });

    expect(
      await boxesOverlap(p, "dialog.popout", "main"),
      "the sheet must sit over page content",
    ).toBe(true);

    expect(await coversItself(p, "dialog.popout")).toEqual([]);

    await closePage(p);
  }, 30_000);

  it("a link tip from inside the open popout paints over the popout", async () => {
    const p = await openAt(1440, 900);

    await p.click("#demo-popout-1");

    await p.waitForFunction(() => {
      const s = document.querySelector("dialog.popout");
      return s instanceof HTMLDialogElement && s.open;
    });

    await p.hover("dialog.popout .popout-body a");
    await p.waitForSelector(".link-tip.is-open", { timeout: 5000 });

    expect(
      await boxesOverlap(p, ".link-tip", "dialog.popout"),
      "the tip must reach the popout or this proves nothing",
    ).toBe(true);

    /* The tip is pointer-events: none so it never steals its own hover,
       which also hides it from hit testing. It takes hits only for the
       length of this synchronous probe; nothing moves, so no event
       fires in between. */
    const probe = await p.evaluate(() => {
      const tip = document.querySelector(".link-tip");
      const box = document.querySelector("dialog.popout");

      if (!(tip instanceof HTMLElement) || !box) return "missing";

      const t = tip.getBoundingClientRect();
      const b = box.getBoundingClientRect();

      const points = [
        [t.left + t.width / 2, t.top + t.height / 2],
        [
          (Math.max(t.left, b.left) + Math.min(t.right, b.right)) / 2,
          (Math.max(t.top, b.top) + Math.min(t.bottom, b.bottom)) / 2,
        ],
      ];

      tip.style.pointerEvents = "auto";

      const misses = points.flatMap(([x, y]) => {
        const hit = document.elementFromPoint(x, y);

        return hit && tip.contains(hit)
          ? []
          : [
              `(${String(Math.round(x))},${String(Math.round(y))}) hits ${
                hit ? hit.tagName.toLowerCase() : "nothing"
              }.${hit ? (hit.getAttribute("class") ?? "") : ""}`,
            ];
      });

      tip.style.pointerEvents = "";

      return misses.join("; ");
    });

    expect(probe).toBe("");

    await closePage(p);
  }, 30_000);

  /* The overlay rule's second half, checked over the whole page rather
     than one overlay at a time: no element on a page rung (z-index at
     or over --z-skip-link) may sit inside a stacking context with a
     lower z-index than its own, short of the root. Such a context caps
     the element at the context's rung, whatever its own z-index says.
     Top-layer dialogs are outside every context and are skipped. The
     check covers what the demo renders: an overlay the demo does not
     show is not checked, so a new overlay must be demoed to be
     covered. Pages run with transitions and animations off (openAt),
     so a context that exists only mid-animation is not seen. Given a
     floating selector, the check also reports when that element is not
     among the page-rung elements it walked (or the skipped top-layer
     ones), so a check of a closed or missing overlay cannot pass. */
  const cappedLayers = (p: Page, floating?: string): Promise<string[]> =>
    p.evaluate((floatingSel: string | null) => {
      const nameOf = (el: Element): string => {
        const id = el.id ? `#${el.id}` : "";

        const classes = [...el.classList]
          .slice(0, 3)
          .map((c) => `.${c}`)
          .join("");

        return `${el.tagName.toLowerCase()}${id}${classes}`;
      };

      const zOf = (cs: CSSStyleDeclaration): number =>
        cs.zIndex === "auto" ? 0 : Number(cs.zIndex);

      const CONTEXT_WILL_CHANGE = new Set([
        "transform",
        "translate",
        "rotate",
        "scale",
        "opacity",
        "filter",
        "backdrop-filter",
        "perspective",
        "clip-path",
        "mask",
        "mask-image",
        "isolation",
        "mix-blend-mode",
        "contain",
        "position",
        "z-index",
        "offset-path",
        "view-transition-name",
        "mask-border",
        "mask-border-source",
        "-webkit-mask-box-image",
        "-webkit-mask-box-image-source",
      ]);

      /* Why an element forms a stacking context, or "" if it does not. */
      const contextReason = (el: Element): string => {
        const cs = getComputedStyle(el);

        const parent = el.parentElement
          ? getComputedStyle(el.parentElement).display
          : "";

        const item = /\b(flex|grid)\b/.test(parent);

        if (cs.position === "fixed" || cs.position === "sticky") {
          return `position: ${cs.position}`;
        }

        if (cs.zIndex !== "auto" && (cs.position !== "static" || item)) {
          return `z-index: ${cs.zIndex} on a positioned or flex/grid item`;
        }

        if (Number(cs.opacity) < 1) return `opacity: ${cs.opacity}`;

        for (const prop of [
          "transform",
          "translate",
          "rotate",
          "scale",
          "filter",
          "backdrop-filter",
          "perspective",
          "clip-path",
          "mask-image",
          "-webkit-mask-image",
          "mask-border-source",
          "-webkit-mask-box-image-source",
          "offset-path",
          "view-transition-name",
        ]) {
          const v = cs.getPropertyValue(prop);
          if (v && v !== "none") return `${prop}: ${v}`;
        }

        if (cs.isolation === "isolate") return "isolation: isolate";

        if (/\b(paint|layout|strict|content)\b/.test(cs.contain)) {
          return `contain: ${cs.contain}`;
        }

        const will = cs.willChange
          .split(",")
          .map((w) => w.trim())
          .filter((w) => CONTEXT_WILL_CHANGE.has(w));

        if (will.length > 0) return `will-change: ${will.join(", ")}`;

        if (cs.mixBlendMode !== "normal") {
          return `mix-blend-mode: ${cs.mixBlendMode}`;
        }

        if (cs.containerType !== "normal") {
          return `container-type: ${cs.containerType}`;
        }

        return "";
      };

      const root = getComputedStyle(document.documentElement);
      const floor = Number(root.getPropertyValue("--z-skip-link").trim());

      if (!Number.isFinite(floor) || floor <= 0) {
        return [`--z-skip-link did not resolve: "${String(floor)}"`];
      }

      const offenders: string[] = [];
      const seen = new Set<Element>();

      for (const el of document.querySelectorAll("*")) {
        if (el.matches(":modal")) {
          seen.add(el);
          continue;
        }

        const cs = getComputedStyle(el);
        if (cs.zIndex === "auto") continue;

        const z = Number(cs.zIndex);
        if (z < floor) continue;

        seen.add(el);

        for (
          let a = el.parentElement;
          a && a !== document.documentElement;
          a = a.parentElement
        ) {
          if (a.matches(":modal")) break;

          const reason = contextReason(a);
          const az = zOf(getComputedStyle(a));

          if (reason && az < z) {
            offenders.push(
              `${nameOf(el)} (z ${String(z)}) is capped by ${nameOf(a)} (z ${String(az)}, ${reason})`,
            );
          }
        }
      }

      if (floatingSel !== null) {
        const target = document.querySelector(floatingSel);

        if (!target || !seen.has(target)) {
          offenders.push(
            `${floatingSel} is not among the page-rung or top-layer elements checked`,
          );
        }
      }

      return offenders;
    }, floating ?? null);

  /* Waits for an overlay's open state: "" once it holds, otherwise
     what never became true. */
  const waitOpen = async (
    p: Page,
    what: string,
    check: () => boolean,
  ): Promise<string> => {
    try {
      await p.waitForFunction(check, { timeout: 5000 });
      return "";
    } catch {
      return `${what} never held`;
    }
  };

  /* Each overlay the demo opens, opened the way a user does. open
     returns "" once the overlay is really open, or why it is not;
     floating is the element that must be among those checked. */
  const OVERLAYS: Record<
    string,
    {
      floating: string | null;
      open: (p: Page, width: number) => Promise<string>;
    }
  > = {
    "nothing open": { floating: null, open: () => Promise.resolve("") },
    "palette panel": {
      floating: ".site-toolbar-body",
      open: async (p) => {
        await p.click(".site-knob > summary");

        return waitOpen(p, ".site-knob[open]", () =>
          Boolean(document.querySelector(".site-knob[open]")),
        );
      },
    },
    "mobile menu": {
      floating: "#primary-menu",
      open: async (p) => {
        await p.click(".menu-toggle");

        return waitOpen(p, "#primary-menu.open", () =>
          Boolean(document.querySelector("#primary-menu.open")),
        );
      },
    },
    "search flyout": {
      floating: ".navigation-search-form",
      open: async (p) => {
        await p.click(".navigation-search-icon");

        /* Past the opacity fade: the open class lands at once, the form
           reaches full opacity a transition later. */
        return waitOpen(p, ".navigation-search-wrap.search-open", () => {
          const f = document.querySelector(".navigation-search-form");
          return (
            document.querySelector(".navigation-search-wrap.search-open") !==
              null &&
            f !== null &&
            getComputedStyle(f).opacity === "1"
          );
        });
      },
    },
    popout: {
      floating: "dialog.popout",
      open: async (p, width) => {
        await p.$eval("#demo-popout-2", (el) => {
          el.scrollIntoView({ block: "center" });
        });

        await p.click("#demo-popout-2");

        const state = await waitOpen(p, "dialog.popout[open]", () => {
          const d = document.querySelector("dialog.popout");
          return d instanceof HTMLDialogElement && d.open;
        });

        if (state) return state;

        /* The phone sheet is modal (top layer); wider, it is not. */
        const want = width <= 390;

        const modal = await p.$eval("dialog.popout", (d) =>
          d.matches(":modal"),
        );

        return modal === want
          ? ""
          : `dialog.popout is ${modal ? "" : "not "}modal at ${String(width)}px`;
      },
    },
  };

  /* The menu toggle shows only at and below 991px, so the menu runs at
     390 alone. */
  const STATES = [
    {
      width: 1440,
      height: 900,
      open: ["nothing open", "palette panel", "search flyout", "popout"],
    },
    {
      width: 1024,
      height: 800,
      open: ["nothing open", "palette panel", "search flyout", "popout"],
    },
    {
      width: 390,
      height: 844,
      open: [
        "nothing open",
        "palette panel",
        "mobile menu",
        "search flyout",
        "popout",
      ],
    },
  ];

  it("no page layer sits inside a lower stacking context, with each overlay open", async () => {
    const found: string[] = [];
    const ran: string[] = [];

    for (const { width, height, open } of STATES) {
      for (const name of open) {
        const overlay = OVERLAYS[name];
        const p = await openAt(width, height);

        try {
          const problem = await overlay.open(p, width);

          if (problem) {
            found.push(
              `${String(width)}px, ${name}: did not open (${problem})`,
            );
          } else {
            ran.push(`${String(width)}px ${name}`);

            const lines = await cappedLayers(p, overlay.floating ?? undefined);

            for (const line of lines) {
              found.push(`${String(width)}px, ${name}: ${line}`);
            }
          }
        } finally {
          await closePage(p);
        }
      }
    }

    expect(found).toEqual([]);

    expect(ran).toEqual(
      STATES.flatMap(({ width, open }) =>
        open.map((name) => `${String(width)}px ${name}`),
      ),
    );
  }, 120_000);

  /* Controls: the check must be able to fail, for every trigger it
     claims to detect. Each plants one context-forming style on the
     layout wrapper, a z-auto ancestor of the rail, and expects the rail
     reported as capped by it with that reason. */
  it.each([
    ["transform: translateZ(0)", "transform:"],
    ["translate: 1px", "translate:"],
    ["rotate: 1deg", "rotate:"],
    ["scale: 0.99", "scale:"],
    ["filter: blur(0)", "filter:"],
    ["backdrop-filter: blur(1px)", "backdrop-filter:"],
    ["perspective: 100px", "perspective:"],
    ["clip-path: inset(0)", "clip-path:"],
    ["mask-image: linear-gradient(black, black)", "mask-image:"],
    /* Chrome ships mask-border only in its -webkit-mask-box-image
       form, so that is the one plantable here; the unprefixed name is
       still detected for engines that have it. */
    [
      "-webkit-mask-box-image-source: linear-gradient(black, black)",
      "-webkit-mask-box-image-source:",
    ],
    ['offset-path: path("M 0 0 H 1")', "offset-path:"],
    ["view-transition-name: planted", "view-transition-name:"],
    ["opacity: 0.99", "opacity:"],
    ["isolation: isolate", "isolation: isolate"],
    ["contain: paint", "contain:"],
    ["will-change: transform", "will-change: transform"],
    ["will-change: view-transition-name", "will-change: view-transition-name"],
    ["mix-blend-mode: multiply", "mix-blend-mode:"],
    ["container-type: inline-size", "container-type:"],
    ["position: relative; z-index: 0", "z-index: 0"],
  ])(
    "the stacking-context check catches a planted %s",
    async (style, reason) => {
      const p = await openAt(1440, 900);

      try {
        await p.addStyleTag({ content: `.site-layout { ${style}; }` });

        const found = await cappedLayers(p);

        expect(
          found.filter(
            (line) =>
              line.startsWith("aside.site-rail") &&
              line.includes("div.site-layout") &&
              line.includes(reason),
          ),
          found.join("\n"),
        ).toHaveLength(1);
      } finally {
        await closePage(p);
      }
    },
    30_000,
  );

  it("the footer's site-info is the copyright line alone", async () => {
    /* The site-name home link under the copyright retired (owner call
       2026-09-14). The masthead and the Ecosystem group's bold entry
       already say where you are. Read in the browser so the rendered
       text, line breaks included, is the measure. */
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const p = await desktopPage(browser, 1400, 900);
    page = p;
    await isolate(p);
    await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    const info = await p.$eval("footer .site-info", (el) => ({
      text: (el as HTMLElement).innerText.trim(),
      links: el.querySelectorAll("a").length,
    }));

    expect(info.text).toMatch(/^Copyright © \d{4} \S/);
    expect(info.text, "one line, no site name under it").not.toContain("\n");
    expect(info.links, "no home link in the copyright block").toBe(0);

    await p.close();
    page = undefined;
  }, 30_000);

  it("a saved palette paints from the head stamp, before any module script runs", async () => {
    /* Owner report 2026-09-13: on a cold load over a slow network the
       page showed the shipped amber until the bundle arrived, derived
       the ramp, and repainted. The editor now stores the derived ramp
       beside the bases and Base.astro sets those properties from an
       inline head script, the same way Shell stamps the theme. Proven
       here by seeding storage the way the editor writes it, then
       blocking every module script: if the palette still lands, the
       bundle was not what painted it. */
    const p = await open();
    await p.click("[data-palette-editor] summary");

    await p.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>(
        'input[data-palette-base="1"]',
      );

      if (!input) throw new Error("no base-1 input");
      input.value = "#2f9e44";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    /* the editor applies, and so stores, a pick on the next frame */
    await p.waitForFunction(
      () => localStorage.getItem("hbui-palette") !== null,
    );

    const saved = await p.evaluate(() => localStorage.getItem("hbui-palette"));
    expect(saved, "the editor wrote nothing to storage").not.toBeNull();
    await p.close();

    if (!browser) throw new Error("no browser (beforeAll failed)");
    const cold = await desktopPage(browser);
    page = cold;

    await cold.evaluateOnNewDocument((raw: string) => {
      localStorage.clear();
      localStorage.setItem("hbui-palette", raw);
    }, saved ?? "");

    /* Fixture mode for ecosystem.json (this test asserts nothing about
       the footer, but the suite is hermetic end to end: nothing here
       may reach the live endpoint), plus the /_astro/ script block
       this test is actually about, both through routeEcosystem's one
       handler. */
    let blocked = 0;

    await routeEcosystem(cold, "fixture", (req) => {
      if (req.resourceType() !== "script" || !req.url().includes("/_astro/")) {
        return false;
      }

      blocked += 1;
      void req.abort();
      return true;
    });

    await cold.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    const brand1500 = await cold.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--brand-1-500")
        .trim(),
    );

    expect(
      blocked,
      "no module script was requested, so nothing was proven",
    ).toBeGreaterThan(0);

    expect(brand1500).toBe("#2f9e44");
  }, 30_000);

  it("the StatLedger demo is a dl with one row of three cells, the third accented", async () => {
    const p = await open();

    const cells = await p.$$eval("#components .stat-ledger dl > div", (els) =>
      els.map((e) => ({
        left: Math.round(e.getBoundingClientRect().left),
        top: Math.round(e.getBoundingClientRect().top),
        dt: e.querySelector("dt")?.textContent.trim() ?? "",
        accent:
          e
            .querySelector("dd")
            ?.classList.contains("stat-ledger-value-accent") ?? false,
      })),
    );

    expect(cells.map((c) => c.dt)).toEqual(["Sample A", "Sample B", "Ratio"]);
    expect(new Set(cells.map((c) => c.top)).size).toBe(1);
    expect(new Set(cells.map((c) => c.left)).size).toBe(3);
    expect(cells.map((c) => c.accent)).toEqual([false, false, true]);

    expect(
      await p.$eval("#components section.stat-ledger", (el) =>
        el.getAttribute("aria-label"),
      ),
    ).toBe("Sample figures");
  });

  it("at phone width the StatLedger stacks and its long value stays inside the box", async () => {
    const p = await openPhone();

    const geo = await p.$eval("#components .stat-ledger", (el) => {
      const box = el.getBoundingClientRect();

      const cells = [...el.querySelectorAll("dl > div")].map((c) => {
        const r = c.getBoundingClientRect();
        return { left: Math.round(r.left), right: r.right };
      });

      return {
        right: box.right,
        cells,
        page: document.documentElement.scrollWidth,
        vw: window.innerWidth,
      };
    });

    expect(new Set(geo.cells.map((c) => c.left)).size).toBe(1);

    for (const c of geo.cells) {
      expect(c.right).toBeLessThanOrEqual(geo.right + 0.5);
    }

    expect(geo.page).toBeLessThanOrEqual(geo.vw);
  });

  it("the scroll-to-top box wears the house stroke like every other box", async () => {
    const p = await open();

    const look = await p.$eval("#scroll-to-top", (el) => {
      const probe = document.createElement("span");

      probe.style.border = "var(--stroke) solid var(--rule)";
      document.body.append(probe);

      const want = getComputedStyle(probe);
      const cs = getComputedStyle(el);

      const out = {
        stroke: cs.borderTopWidth === want.borderTopWidth,
        rule: cs.borderTopColor === want.borderTopColor,
      };

      probe.remove();

      return out;
    });

    expect(look).toEqual({ stroke: true, rule: true });
  });

  describe("choice controls", () => {
    /* The house radio and checkbox (.choice in patterns.css): an ink
       ring at the stroke width, round for a radio and square for a
       checkbox, with an accent mark that shows only when checked. */
    async function looks(p: Page): Promise<
      {
        type: string;
        checked: boolean;
        appearance: string;
        ring: boolean;
        round: string;
        mark: boolean;
        drawn: boolean;
        shown: boolean;
      }[]
    > {
      return p.$$eval(".demo-choices .choice input", (inputs) => {
        const probe = document.createElement("span");

        probe.style.color = "var(--accent-1-ink)";
        probe.style.borderColor = "var(--ink)";
        document.body.append(probe);

        const want = getComputedStyle(probe);

        const out = inputs.map((el) => {
          const input = el;
          const cs = getComputedStyle(input);
          const mark = getComputedStyle(input, "::before");

          return {
            type: input.type,
            checked: input.checked,
            appearance: cs.appearance,
            ring: cs.borderTopColor === want.borderTopColor,
            round: cs.borderTopLeftRadius,
            mark: mark.backgroundColor === want.color,
            /* The mark is generated content with a real box: without
               content: "" there is no ::before at all, and a zero size
               would draw nothing whatever its color. */
            drawn:
              mark.content === '""' &&
              parseFloat(mark.width) > 0 &&
              parseFloat(mark.height) > 0,
            shown:
              mark.transform === "none" ||
              mark.transform === "matrix(1, 0, 0, 1, 0, 0)",
          };
        });

        probe.remove();

        return out;
      });
    }

    it("the demo shows radios and checkboxes in the house style, light and dark", async () => {
      const p = await open();
      const surfaces: string[] = [];

      for (const theme of ["light", "dark"] as const) {
        await p.evaluate((t: string) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        surfaces.push(await surfaceColor(p));
        const all = await looks(p);
        const types = new Set(all.map((c) => c.type));

        expect(types, theme).toEqual(new Set(["radio", "checkbox"]));

        expect(
          all.some((c) => c.checked),
          theme,
        ).toBe(true);

        expect(
          all.some((c) => !c.checked),
          theme,
        ).toBe(true);

        for (const c of all) {
          expect(c, `${theme} ${c.type}`).toEqual({
            type: c.type,
            checked: c.checked,
            appearance: "none",
            ring: true,
            round: c.type === "radio" ? "50%" : "0px",
            mark: true,
            drawn: true,
            shown: c.checked,
          });
        }
      }

      expect(surfaces[0], "the theme never changed").not.toBe(surfaces[1]);
    });

    it("clicking a checkbox's label shows its mark, and clicking again hides it", async () => {
      const p = await open();
      const box = '.demo-choices .choice input[type="checkbox"]:not(:checked)';

      const id = await p.$eval(box, (el) => {
        el.closest("label")?.scrollIntoView({ block: "center" });

        return el.value;
      });

      const sel = `.demo-choices .choice input[type="checkbox"][value="${id}"]`;

      const shown = (): Promise<boolean> =>
        p.$eval(sel, (el) => {
          const t = getComputedStyle(el, "::before").transform;

          return t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)";
        });

      expect(await shown()).toBe(false);

      /* A real pointer click on the label's text, through the page's
         hit testing, not a scripted element.click(). */
      const label = `.demo-choices label:has(> input[value="${id}"])`;

      await p.click(label);
      expect(await shown()).toBe(true);

      await p.click(label);
      expect(await shown()).toBe(false);
    });

    it("forced colors get the system controls back", async () => {
      const p = await open();
      const cdp = await p.createCDPSession();

      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "forced-colors", value: "active" }],
      });

      const appearances = await p.$$eval(".demo-choices .choice input", (els) =>
        els.map((el) => getComputedStyle(el).appearance),
      );

      expect(appearances.length).toBeGreaterThan(0);
      expect(new Set(appearances)).toEqual(new Set(["auto"]));
    });
  });

  describe("form controls", () => {
    async function setTheme(p: Page, t: "light" | "dark"): Promise<void> {
      await p.evaluate((theme: string) => {
        if (theme === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;
      }, t);
    }

    it("an unclassed native control takes the first accent's ink, light and dark", async () => {
      const p = await open();

      for (const theme of ["light", "dark"] as const) {
        await setTheme(p, theme);

        const same = await p.evaluate(() => {
          const box = document.createElement("input");
          const probe = document.createElement("span");

          box.type = "checkbox";
          probe.style.color = "var(--accent-1-ink)";
          document.body.append(box, probe);

          const got = getComputedStyle(box).accentColor;
          const want = getComputedStyle(probe).color;

          box.remove();
          probe.remove();

          return { got, want };
        });

        expect(same.got, theme).toBe(same.want);
      }
    });

    it("selected text is the second accent with its on-accent text, light and dark", async () => {
      const p = await open();

      for (const theme of ["light", "dark"] as const) {
        await setTheme(p, theme);

        const look = await p.evaluate(() => {
          const para = document.querySelector("main p") ?? document.body;
          const probe = document.createElement("span");

          probe.style.backgroundColor = "var(--accent-2)";
          probe.style.color = "var(--on-accent-2)";
          document.body.append(probe);

          const want = getComputedStyle(probe);
          const sel = getComputedStyle(para, "::selection");

          const out = {
            ground: sel.backgroundColor === want.backgroundColor,
            text: sel.color === want.color,
            ink: sel.color,
            fill: sel.backgroundColor,
          };

          probe.remove();

          return out;
        });

        expect({ ground: look.ground, text: look.text }, theme).toEqual({
          ground: true,
          text: true,
        });

        expect(
          contrastRatio(look.ink, look.fill),
          `${theme} selection: ${look.ink} on ${look.fill}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    interface FieldLook {
      cls: string;
      tag: string;
      type: string;
      stroke: boolean;
      ring: boolean;
      well: boolean;
      radius: string;
      fills: boolean;
      opacity: string;
      appearance: string;
      chevron: boolean;
      fileRing: boolean;
      fileRadius: string;
    }

    /* Every house field under root, measured against probes of the
       theme tokens, so a dark theme or a palette edit cannot pass on a
       hard-coded color. */
    async function fieldLooks(p: Page, root: string): Promise<FieldLook[]> {
      return p.$$eval(
        `${root} :is(.field-input, .field-select, .field-textarea, .field-file, .field-color)`,
        (els) => {
          const probe = document.createElement("span");

          probe.style.border = "var(--stroke) solid var(--ink)";
          probe.style.backgroundColor = "var(--well)";
          probe.style.color = "var(--error-ink)";
          document.body.append(probe);

          const want = getComputedStyle(probe);
          const stroke = want.borderTopWidth;
          const ink = want.borderTopColor;
          const well = want.backgroundColor;
          const error = want.color;

          const out = els.map((el) => {
            const cs = getComputedStyle(el);
            const file = getComputedStyle(el, "::file-selector-button");
            const field = el.closest(".field");
            const invalid = el.getAttribute("aria-invalid") === "true";

            const cls =
              [...el.classList].find((c) => c.startsWith("field-")) ?? "";

            return {
              cls,
              tag: el.tagName.toLowerCase(),
              type: el.getAttribute("type") ?? "",
              stroke: cs.borderTopWidth === stroke,
              ring: cs.borderTopColor === (invalid ? error : ink),
              well: cls === "field-color" || cs.backgroundColor === well,
              radius: cs.borderTopLeftRadius,
              fills:
                cls === "field-color" ||
                (field !== null &&
                  Math.abs(
                    el.getBoundingClientRect().width - field.clientWidth,
                  ) < 1),
              opacity: cs.opacity,
              appearance: cs.appearance,
              chevron: cs.backgroundImage !== "none",
              fileRing: cls !== "field-file" || file.borderTopColor === ink,
              fileRadius:
                cls === "field-file" ? file.borderTopLeftRadius : "0px",
            };
          });

          probe.remove();

          return out;
        },
      );
    }

    async function fieldTexts(
      p: Page,
      root: string,
    ): Promise<{ label: boolean; hint: boolean; error: boolean }> {
      return p.$eval(root, (r) => {
        const probe = document.createElement("span");

        probe.style.color = "var(--ink-muted)";
        probe.style.borderColor = "var(--error-ink)";
        document.body.append(probe);

        const want = getComputedStyle(probe);
        const label = r.querySelector(".field-label");
        const hint = r.querySelector(".field-hint");
        const error = r.querySelector(".field-error");

        const out = {
          label:
            label !== null && Number(getComputedStyle(label).fontWeight) >= 700,
          hint: hint !== null && getComputedStyle(hint).color === want.color,
          error:
            error !== null &&
            getComputedStyle(error).color === want.borderTopColor,
        };

        probe.remove();

        return out;
      });
    }

    function expectHouseFields(all: FieldLook[], label: string): void {
      const classes = new Set(all.map((f) => f.cls));

      expect(classes, label).toEqual(
        new Set([
          "field-input",
          "field-select",
          "field-textarea",
          "field-file",
          "field-color",
        ]),
      );

      for (const f of all) {
        const what = `${label} ${f.cls} ${f.type}`;

        expect(
          {
            stroke: f.stroke,
            ring: f.ring,
            well: f.well,
            radius: f.radius,
            fills: f.fills,
            fileRing: f.fileRing,
            fileRadius: f.fileRadius,
          },
          what,
        ).toEqual({
          stroke: true,
          ring: true,
          well: true,
          radius: "0px",
          fills: true,
          fileRing: true,
          fileRadius: "0px",
        });

        if (f.cls === "field-select") {
          expect(f.appearance, what).toBe("none");
          expect(f.chevron, what).toBe(true);
        }
      }
    }

    it("the fields wear the house box, light and dark", async () => {
      const p = await open();

      for (const theme of ["light", "dark"] as const) {
        await setTheme(p, theme);

        const all = await fieldLooks(p, ".demo-fields");

        expectHouseFields(all, theme);

        expect(await fieldTexts(p, ".demo-fields"), theme).toEqual({
          label: true,
          hint: true,
          error: true,
        });
      }
    });

    it("Field wires labels, hints, errors and required", async () => {
      const p = await open();

      const facts = await p.$eval(".demo-fields", (root) => {
        const controls = [
          ...root.querySelectorAll(".field :is(input, select, textarea)"),
        ];

        const errored = root.querySelector('[aria-invalid="true"]');
        const id = errored?.id ?? "";
        const plain = root.querySelector('.field input[type="number"]');
        const required = root.querySelector(".field [required]");

        return {
          count: controls.length,
          labelled: controls.every(
            (c) =>
              c.id !== "" &&
              document.querySelectorAll(`label[for="${c.id}"]`).length === 1,
          ),
          kinds: controls.map(
            (c) =>
              `${c.tagName.toLowerCase()}:${c.getAttribute("type") ?? ""}:${c.className}`,
          ),
          describedBy: errored?.getAttribute("aria-describedby") ?? null,
          id,
          hint:
            root.querySelector(`[id="${id}-hint"].field-hint`)?.textContent ??
            "",
          error:
            root.querySelector(`[id="${id}-error"].field-error`)?.textContent ??
            "",
          plainDescribed: plain?.hasAttribute("aria-describedby") ?? true,
          plainInvalid: plain?.hasAttribute("aria-invalid") ?? true,
          plainMax: plain?.getAttribute("max") ?? null,
          requiredLabel:
            document
              .querySelector(`label[for="${required?.id ?? ""}"]`)
              ?.textContent.replace(/\s+/g, " ")
              .trim() ?? "",
          options: root.querySelectorAll(".field select option").length,
          textarea: {
            text: root.querySelector(".field textarea")?.textContent ?? "",
            attr: root.querySelector(".field textarea")?.hasAttribute("value"),
          },
        };
      });

      expect(facts.count).toBeGreaterThanOrEqual(7);
      expect(facts.labelled).toBe(true);

      expect(facts.kinds).toEqual(
        expect.arrayContaining([
          "input:text:field-input",
          "input:email:field-input",
          "input:number:field-input",
          "select::field-select",
          "textarea::field-textarea",
          "input:file:field-file",
          "input:color:field-color",
        ]),
      );

      expect(facts.describedBy).toBe(`${facts.id}-hint ${facts.id}-error`);
      expect(facts.hint.trim()).not.toBe("");
      expect(facts.error.trim()).not.toBe("");
      expect(facts.plainDescribed).toBe(false);
      expect(facts.plainInvalid).toBe(false);
      expect(facts.plainMax).not.toBeNull();
      expect(facts.requiredLabel).toMatch(/\(required\)$/);
      expect(facts.options).toBeGreaterThanOrEqual(2);

      /* A textarea's value prop is its starting text, not an attribute. */
      expect(facts.textarea.text).not.toBe("");
      expect(facts.textarea.attr).toBe(false);
    });

    it("the palette editor's pickers are flat house swatches, light and dark", async () => {
      const p = await open();

      for (const theme of ["light", "dark"] as const) {
        await setTheme(p, theme);

        const looks = await p.$$eval(
          "#palette-base-1, #palette-base-2",
          (els) => {
            const probe = document.createElement("span");

            probe.style.border = "var(--stroke) solid var(--ink)";
            document.body.append(probe);

            const want = getComputedStyle(probe);

            const out = els.map((el) => {
              const cs = getComputedStyle(el);

              return {
                radius: cs.borderTopLeftRadius,
                stroke: cs.borderTopWidth === want.borderTopWidth,
                ring: cs.borderTopColor === want.borderTopColor,
              };
            });

            probe.remove();

            return out;
          },
        );

        expect(looks, theme).toEqual([
          { radius: "0px", stroke: true, ring: true },
          { radius: "0px", stroke: true, ring: true },
        ]);
      }
    });

    /* The slider wears Meter's bar: the band ground, an ink rule at the
       stroke width, square ends, and the first accent's ink filled to
       the value; the knob is a square press box. */
    async function sliderLook(p: Page, sel: string) {
      return p.$eval(sel, (el) => {
        const probe = document.createElement("span");

        probe.style.border = "var(--stroke) solid var(--ink)";
        probe.style.backgroundColor = "var(--band)";
        probe.style.color = "var(--accent-1-ink)";
        document.body.append(probe);

        const want = getComputedStyle(probe);
        const cs = getComputedStyle(el);
        const knob = getComputedStyle(el, "::-webkit-slider-thumb");
        const input = el as HTMLInputElement;

        const share =
          ((Number(input.value) - Number(input.min || "0")) /
            (Number(input.max || "100") - Number(input.min || "0"))) *
          100;

        const out = {
          appearance: cs.appearance,
          stroke: cs.borderTopWidth === want.borderTopWidth,
          ring: cs.borderTopColor === want.borderTopColor,
          band: cs.backgroundColor === want.backgroundColor,
          radius: cs.borderTopLeftRadius,
          fillInk: cs.backgroundImage.includes(want.color),
          fill: input.style.getPropertyValue("--range-fill"),
          share: `${String(Math.round(share * 100) / 100)}%`,
          layers: cs.backgroundImage.split("gradient(").length - 1,
          knobRadius: knob.borderTopLeftRadius,
          knobRing: knob.borderTopColor === want.borderTopColor,
        };

        probe.remove();

        return out;
      });
    }

    it("the slider wears Meter's bar with a square knob, filled to its value, light and dark", async () => {
      const p = await open();

      for (const theme of ["light", "dark"] as const) {
        await setTheme(p, theme);

        const look = await sliderLook(p, ".demo-fields .field-range");

        expect(look, theme).toMatchObject({
          appearance: "none",
          stroke: true,
          ring: true,
          band: true,
          radius: "0px",
          fillInk: true,
          knobRadius: "0px",
          knobRing: true,
        });

        expect(look.fill, theme).toBe(look.share);
      }
    });

    it("the slider's fill follows the keyboard", async () => {
      const p = await open();
      const sel = ".demo-fields .field-range";
      const before = await sliderLook(p, sel);

      await p.focus(sel);
      await p.keyboard.press("ArrowRight");

      const after = await sliderLook(p, sel);

      expect(after.fill).not.toBe(before.fill);
      expect(after.fill).toBe(after.share);
    });

    it("a segmented slider adds Meter's ticks over the fill", async () => {
      const p = await open();

      const plain = await sliderLook(
        p,
        ".demo-fields .field-range:not(.field-range-segmented)",
      );

      const ticked = await sliderLook(p, ".demo-fields .field-range-segmented");

      expect(ticked.layers).toBe(plain.layers + 1);
    });

    it("forced colors get the system slider back", async () => {
      const p = await open();
      const cdp = await p.createCDPSession();

      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "forced-colors", value: "active" }],
      });

      expect(
        await p.$eval(
          ".demo-fields .field-range",
          (el) => getComputedStyle(el).appearance,
        ),
      ).toBe("auto");
    });

    it("a disabled field drops to half opacity", async () => {
      const p = await open();

      const opacities = await p.$$eval(
        ".demo-fields :is(.field-input, .field-select, .field-textarea, .field-file):disabled",
        (els) => els.map((el) => getComputedStyle(el).opacity),
      );

      expect(opacities.length).toBeGreaterThan(0);
      expect(new Set(opacities)).toEqual(new Set(["0.5"]));
    });

    it("forced colors get the system dropdown back", async () => {
      const p = await open();
      const cdp = await p.createCDPSession();

      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "forced-colors", value: "active" }],
      });

      const look = await p.$eval(".demo-fields .field-select", (el) => {
        const cs = getComputedStyle(el);

        return { appearance: cs.appearance, border: cs.borderTopStyle };
      });

      expect(look).toEqual({ appearance: "auto", border: "solid" });
    });
  });

  describe("consent banner", () => {
    interface ConsentOpen {
      width?: number;
      height?: number;
      path?: string;
      stored?: string;
      gpc?: boolean;
      /* A phone-class page (touch, mobile viewport) at 390px. */
      phone?: boolean;
      blockScripts?: boolean;
      /* Counts the module scripts blockScripts aborted, so a head-stamp
         test can prove the bundle was really requested and refused. */
      blocked?: { n: number };
      animate?: boolean;
      /* Collects every request to a Google host; each one is answered
         with a stub so the suite never reaches Google. */
      google?: string[];
    }

    async function openConsent(o: ConsentOpen = {}): Promise<Page> {
      if (!browser) throw new Error("no browser (beforeAll failed)");

      const p = o.phone
        ? await phonePage(browser)
        : await desktopPage(browser, o.width, o.height);

      page = p;

      await p.evaluateOnNewDocument(
        (key: string, stored: string | null, gpc: boolean) => {
          try {
            localStorage.clear();
            if (stored !== null) localStorage.setItem(key, stored);
          } catch {
            /* storage unavailable */
          }

          if (gpc) {
            Object.defineProperty(navigator, "globalPrivacyControl", {
              value: true,
              configurable: true,
            });
          }
        },
        CONSENT_KEY,
        o.stored ?? null,
        o.gpc === true,
      );

      await routeEcosystem(
        p,
        "fixture",
        (req) => {
          const url = req.url();

          if (o.blockScripts && /\/_astro\/.*\.js/.test(url)) {
            if (o.blocked) o.blocked.n += 1;
            void req.abort();
            return true;
          }

          if (GOOGLE_HOST.test(new URL(url).hostname)) {
            o.google?.push(url);

            void req.respond(
              url.includes("ytimg.com")
                ? { status: 200, contentType: "image/png", body: PIXEL_PNG }
                : {
                    status: 200,
                    contentType: "text/html",
                    body: "<!doctype html><title>stub</title>",
                  },
            );

            return true;
          }

          return false;
        },
        "unanswered",
      );

      await p.goto(`${ORIGIN}${o.path ?? "/"}`, { waitUntil: "networkidle0" });

      if (!o.animate) {
        await stopMotion(p);
      }

      return p;
    }

    /* The banner slides out for 220ms before it hides, whatever the
       page's CSS transitions are doing. */
    async function waitHidden(p: Page): Promise<void> {
      await p.waitForFunction(
        () =>
          document.querySelector<HTMLElement>("[data-consent-banner]")
            ?.hidden === true,
        { timeout: 3000 },
      );
    }

    const bannerHidden = (p: Page): Promise<boolean> =>
      p.$eval("[data-consent-banner]", (b) => (b as HTMLElement).hidden);

    const consentState = (p: Page): Promise<string | undefined> =>
      p.evaluate(() => document.documentElement.dataset.consentState);

    async function choose(p: Page, choice: "essential" | "all"): Promise<void> {
      await p.click(`button[data-consent="${choice}"]`);
    }

    it("the head stamp sets data-consent-state from storage with the bundle blocked", async () => {
      const all = JSON.stringify({ choice: "all", version: 1, date: "x" });
      const blocked1 = { n: 0 };

      const p1 = await openConsent({
        stored: all,
        blockScripts: true,
        blocked: blocked1,
      });

      expect(blocked1.n, "no module script was blocked").toBeGreaterThan(0);
      expect(await consentState(p1)).toBe("all");
      await p1.close();

      const blocked2 = { n: 0 };

      const p2 = await openConsent({
        stored: "{nope",
        blockScripts: true,
        blocked: blocked2,
      });

      expect(blocked2.n, "no module script was blocked").toBeGreaterThan(0);
      expect(await consentState(p2)).toBe("essential");
    });

    it("GPC keeps the banner away and the state essential", async () => {
      const p = await openConsent({ gpc: true });

      await waitHidden(p);
      expect(await consentState(p)).toBe("essential");
    });

    it("the banner is a region named Half-Built Cookies", async () => {
      const p = await openConsent();
      const el = await p.$("[data-consent-banner]");

      if (!el) throw new Error("no banner");

      const snap = await p.accessibility.snapshot({
        root: el,
        interestingOnly: false,
      });

      expect(snap?.role).toBe("region");
      expect(snap?.name).toBe("Half-Built Cookies");
    });

    it("first Tab focuses Skip to cookie choices, Enter focuses the banner, next Tab reaches Essential only; the skip link is gone after answering", async () => {
      const p = await openConsent();

      await p.keyboard.press("Tab");

      expect(
        await p.evaluate(() => document.activeElement?.textContent.trim()),
      ).toBe("Skip to cookie choices");

      await p.keyboard.press("Enter");
      expect(await activeId(p)).toBe("consent-banner");

      /* "View cookies" ends the body text, so it comes first. */
      await p.keyboard.press("Tab");

      expect(
        await p.evaluate(() => document.activeElement?.textContent.trim()),
      ).toBe("View cookies");

      await p.keyboard.press("Tab");

      expect(
        await p.evaluate(
          () => (document.activeElement as HTMLElement | null)?.dataset.consent,
        ),
      ).toBe("essential");

      await p.keyboard.press("Enter");
      expect(await p.$('a[href="#consent-banner"]')).toBeNull();
    });

    it("focus is never hidden behind the banner (WCAG 2.4.11)", async () => {
      const p = await openConsent({ width: 1280, height: 800 });

      const hidden: string[] = [];
      let checked = 0;

      for (let i = 0; i < 3000; i++) {
        await p.keyboard.press("Tab");

        const r = await p.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;

          const banner = document.querySelector<HTMLElement>(
            "[data-consent-banner]",
          );

          if (!a || !banner || a === document.body || banner.contains(a)) {
            return {
              done: true,
              visible: false,
              boxTop: 0,
              bottom: 0,
              top: 0,
              label: "",
            };
          }

          const box = a.getBoundingClientRect();

          return {
            done: false,
            visible: box.width > 0 && box.height > 0,
            boxTop: box.top,
            bottom: box.bottom,
            top: banner.getBoundingClientRect().top,
            label: `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ""} ${a.textContent.trim().slice(0, 30)}`,
          };
        });

        if (r.done) break;

        /* An element that fits above the banner must clear it entirely.
           One taller than the room above it (a long code block) can only
           show part of itself, which is what 2.4.11 asks: never
           entirely hidden. */
        const fits = r.bottom - r.boxTop <= r.top;
        const obscured = fits ? r.bottom > r.top + 1 : r.boxTop >= r.top;

        if (r.visible && obscured) hidden.push(r.label);
        if (r.visible) checked++;
      }

      /* The walk really crossed the page before reaching the banner. */
      expect(checked).toBeGreaterThan(100);
      expect(hidden).toEqual([]);
    }, 300_000);

    it("the confirmation takes focus, the status speaks the choice, and it survives a wait", async () => {
      const p = await openConsent();

      await choose(p, "all");

      const active = await p.evaluate(() => ({
        done: document.activeElement?.hasAttribute("data-consent-done"),
        status: document.querySelector("[data-consent-announce]")?.textContent,
      }));

      expect(active).toEqual({
        done: true,
        status: "You've allowed all cookies.",
      });

      /* For five seconds the banner must never hide: the wait watches
         every frame and fails the moment it does, rather than sleeping
         and looking once at the end. */
      const hid = await p
        .waitForFunction(
          () =>
            document.querySelector<HTMLElement>("[data-consent-banner]")
              ?.hidden !== false,
          { timeout: 5000, polling: "raf" },
        )
        .then(
          () => true,
          () => false,
        );

      expect(hid, "the confirmation hid on its own").toBe(false);
      expect(await bannerHidden(p)).toBe(false);
    }, 30_000);

    it("the confirmation closes on an outside pointer down", async () => {
      const p = await openConsent();

      await choose(p, "essential");
      await p.mouse.click(400, 200);
      await waitHidden(p);
    });

    it("the confirmation closes on Escape and hands focus to the main content", async () => {
      const p = await openConsent();

      await choose(p, "essential");
      await p.keyboard.press("Escape");
      await waitHidden(p);
      expect(await activeId(p)).toBe("primary-content");
    });

    it("the confirmation closes on Hide", async () => {
      const p = await openConsent();

      await choose(p, "all");
      await p.click("[data-consent-hide]");
      await waitHidden(p);
    });

    it("return-to-top sits above the banner while it shows and back at 53px after a choice", async () => {
      const p = await openConsent({ width: 1280, height: 800 });

      await p.evaluate(() => {
        window.scrollTo(0, 2000);
      });

      await p.waitForSelector("#scroll-to-top.show");

      const shown = await p.evaluate(() => ({
        btn:
          document.getElementById("scroll-to-top")?.getBoundingClientRect()
            .bottom ?? 0,
        banner:
          document
            .querySelector("[data-consent-banner]")
            ?.getBoundingClientRect().top ?? 0,
      }));

      expect(shown.btn).toBeLessThanOrEqual(shown.banner - 8);

      await choose(p, "essential");
      await p.click("[data-consent-hide]");

      const gap = await p.evaluate(
        () =>
          window.innerHeight -
          (document.getElementById("scroll-to-top")?.getBoundingClientRect()
            .bottom ?? 0),
      );

      expect(Math.round(gap)).toBe(53);
    });

    it("at tablet width the knob and its open panel sit above the banner, and drop back after a choice", async () => {
      const p = await openConsent({ width: 900, height: 800 });

      await p.click(".site-knob > summary");

      const shown = await p.evaluate(() => {
        const rect = (sel: string): DOMRect | undefined =>
          document.querySelector(sel)?.getBoundingClientRect();

        return {
          knob: rect(".site-knob > summary")?.bottom ?? 0,
          panel: rect(".site-toolbar-body")?.bottom ?? 0,
          panelTop: rect(".site-toolbar-body")?.top ?? 0,
          top: rect("[data-consent-banner]")?.top ?? 0,
        };
      });

      expect(shown.knob).toBeLessThanOrEqual(shown.top);
      expect(shown.panel).toBeLessThanOrEqual(shown.top);
      expect(shown.panelTop).toBeGreaterThanOrEqual(0);

      await choose(p, "essential");
      await p.click("[data-consent-hide]");

      const after = await p.evaluate(() => ({
        gap:
          window.innerHeight -
          (document
            .querySelector(".site-knob > summary")
            ?.getBoundingClientRect().bottom ?? 0),
        inset: parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(
            "--floater-bottom",
          ),
        ),
      }));

      /* Back at the floater inset (the package's --floater-bottom). */
      expect(Math.round(after.gap)).toBe(Math.round(after.inset));
    });

    it("at the end of the page the banner sits below the footer and the footer's last link is uncovered", async () => {
      const p = await openConsent({ width: 1280, height: 800 });

      await p.evaluate(() => {
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "instant",
        });
      });

      const geo = await p.evaluate(() => {
        const footer = document.querySelector("footer");
        const links = footer ? [...footer.querySelectorAll("a")] : [];

        return {
          footerBottom: footer?.getBoundingClientRect().bottom ?? 0,
          lastBottom: links.at(-1)?.getBoundingClientRect().bottom ?? 0,
          bannerTop:
            document
              .querySelector("[data-consent-banner]")
              ?.getBoundingClientRect().top ?? 0,
        };
      });

      expect(geo.bannerTop).toBeGreaterThanOrEqual(geo.footerBottom - 1);
      expect(geo.lastBottom).toBeLessThanOrEqual(geo.bannerTop);
    });

    it("under reduced motion the banner has no transition", async () => {
      const p = await openConsent({ animate: true });

      await p.emulateMediaFeatures([
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);

      expect(
        await p.$eval(
          "[data-consent-banner]",
          (b) => getComputedStyle(b).transitionDuration,
        ),
      ).toBe("0s");
    });

    /* Five spots, all the same video: a 16:9 and a 9:16 in the YouTube
       embed demo, and three in the Gallery demo. */
    const SPOTS = 5;

    /* A rickroll whose thumbnail is a puppy, so the poster doesn't give
       it away: YouTube's own music credit on the watch page names
       "Never Gonna Give You Up". */
    const DEMO_VIDEO = "j5a0jTc9S10";

    async function toDemo(p: Page): Promise<void> {
      await p.$eval("#youtube-embed-demo", (el) => {
        el.scrollIntoView({ block: "center", behavior: "instant" });
      });

      await p.waitForNetworkIdle({ idleTime: 300 });
    }

    it("no Google request while unanswered or after Essential only", async () => {
      const google: string[] = [];
      const p = await openConsent({ google });

      expect(await p.$$eval("[data-yt-spot]", (s) => s.length)).toBe(SPOTS);

      await toDemo(p);
      expect(google).toEqual([]);

      await choose(p, "essential");
      await toDemo(p);
      expect(google).toEqual([]);
    });

    it("after All cookies the thumbnails load and no player loads until play", async () => {
      const google: string[] = [];
      const p = await openConsent({ google });

      await choose(p, "all");
      await toDemo(p);

      await p.evaluate(() => {
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "instant",
        });
      });

      await toDemo(p);

      /* The demo's spots share one video, so the browser fetches the
         one thumbnail URL once and every poster shows it. */
      expect(
        google.filter((u) => u.includes("/hqdefault.jpg")).length,
      ).toBeGreaterThan(0);

      expect(
        await p.$$eval(
          ".yt-poster img",
          (imgs, thumb) =>
            imgs.filter((img) => img.getAttribute("src") === thumb).length,
          `https://i.ytimg.com/vi/${DEMO_VIDEO}/hqdefault.jpg`,
        ),
      ).toBe(SPOTS);

      expect(google.filter((u) => u.includes("youtube-nocookie"))).toEqual([]);
    });

    it("pressing play loads one nocookie iframe with autoplay=1 for that spot only", async () => {
      const google: string[] = [];
      const p = await openConsent({ google });

      await choose(p, "all");
      await toDemo(p);
      await p.click("[data-yt-spot] [data-yt-play]");
      await p.waitForSelector("iframe.yt-player");

      expect(await p.$$eval("iframe.yt-player", (f) => f.length)).toBe(1);

      expect(google.filter((u) => u.includes("youtube-nocookie"))).toEqual([
        `https://www.youtube-nocookie.com/embed/${DEMO_VIDEO}?autoplay=1`,
      ]);
    });

    it("the corner box hides while a spot plays inline, and the plate modal plays a popped poster", async () => {
      const p = await openConsent({ google: [] });

      await choose(p, "all");
      await p.click("[data-consent-hide]");
      await toDemo(p);

      const cornerShown = (i: number): Promise<boolean> =>
        p.$$eval(
          "[data-yt-spot] .yt-corner",
          (els, n) => getComputedStyle(els[n]).display !== "none",
          i,
        );

      expect(await cornerShown(0)).toBe(true);
      await p.click("[data-yt-spot] [data-yt-play]");
      expect(await cornerShown(0)).toBe(false);

      const corners = await p.$$("[data-yt-spot] .yt-corner");

      /* Two frames after the jump scroll before the pointer goes down:
         clicked at once, the click intermittently missed the box under
         full-suite load and the modal never opened. */
      await corners[1]?.evaluate(async (c) => {
        c.scrollIntoView({ block: "center", behavior: "instant" });

        await new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(done));
        });
      });

      await corners[1]?.click();
      await p.waitForSelector("dialog[open] [data-yt-play]");

      /* The popped box keeps its shape at a real size: its contents are
         absolutely positioned, so nothing else gives the plate a width. */
      const popped = await p.$eval("dialog[open] .yt-frame", (f) => {
        const r = f.getBoundingClientRect();

        return { w: r.width, h: r.height, vh: window.innerHeight };
      });

      expect(popped.w).toBeGreaterThan(200);
      expect(popped.h).toBeLessThanOrEqual(popped.vh);
      expect(Math.abs(popped.h / popped.w - 16 / 9)).toBeLessThan(0.02);

      await p.click("dialog[open] [data-yt-play]");
      expect(await p.$("dialog[open] iframe.yt-player")).not.toBeNull();
    });

    it("going back to essential through the spot's settings link removes thumbnails and players", async () => {
      const p = await openConsent({ google: [] });

      await choose(p, "all");
      await p.click("[data-consent-hide]");
      await toDemo(p);
      await p.click("[data-yt-spot] [data-yt-play]");

      /* The house link is hidden in the all state, so reopen the
         question the way a footer or demo link would. */
      await p.evaluate(() => {
        document
          .querySelector<HTMLElement>("[data-yt-spot] [data-consent-open]")
          ?.click();
      });

      await choose(p, "essential");

      expect(await p.$("iframe.yt-player")).toBeNull();
      expect(await p.$(".yt-poster")).toBeNull();

      expect(
        await p.$eval(
          "[data-yt-spot] .yt-house",
          (h) => getComputedStyle(h).display,
        ),
      ).not.toBe("none");
    });

    it("without its script the settings form stays hidden, and with it the form shows", async () => {
      const blocked = await openConsent({
        path: "/cookies/",
        blockScripts: true,
      });

      expect(
        await blocked.$eval("form[data-consent-settings]", (f) => f.hidden),
      ).toBe(true);

      await blocked.close();

      const p = await openConsent({ path: "/cookies/" });

      expect(
        await p.$eval("form[data-consent-settings]", (f) => f.hidden),
      ).toBe(false);
    });

    it("a stored all paints the poster frame, not the house text, before any script runs", async () => {
      const all = JSON.stringify({ choice: "all", version: 1, date: "x" });
      const blocked = { n: 0 };

      const p = await openConsent({
        stored: all,
        blockScripts: true,
        blocked,
      });

      expect(blocked.n, "no module script was blocked").toBeGreaterThan(0);

      expect(
        await p.$eval(
          "[data-yt-spot] .yt-house",
          (h) => getComputedStyle(h).display,
        ),
      ).toBe("none");
    });

    it("has no WCAG 2.2 AA violations in the YouTube demo, house and poster states, both themes", async () => {
      const p = await openConsent({ google: [] });

      for (const theme of ["light", "dark"] as const) {
        await p.evaluate((t: string) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        await settleFrames(p);

        const house = await runAxe(p);

        expect(house, report(`${theme} house`, house)).toEqual([]);
      }

      await choose(p, "all");
      await p.click("[data-consent-hide]");

      for (const theme of ["light", "dark"] as const) {
        await p.evaluate((t: string) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        await settleFrames(p);

        const poster = await runAxe(p);

        expect(poster, report(`${theme} poster`, poster)).toEqual([]);
      }
    }, 120_000);

    describe("cookies page", () => {
      /* Every name the site keeps in the browser: Cloudflare's cookie
         plus the local storage keys, each from the module that owns it. */
      const KEYS = [
        "cf_clearance",
        CONSENT_STORAGE_KEY,
        THEME_STORAGE_KEY,
        PALETTE_STORAGE_KEY,
        ECOSYSTEM_CACHE_KEY,
      ];

      const listed = (p: Page): Promise<string[]> =>
        p.$$eval("main code", (els) => els.map((c) => c.textContent.trim()));

      async function settingsSave(
        p: Page,
        choice: "essential" | "all",
      ): Promise<void> {
        /* Centered first: with the banner up, the bottom of the window
           sits under it, the way a reader would scroll it into view. */
        await p.$eval("form[data-consent-settings]", (f) => {
          f.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await p.click(`form[data-consent-settings] input[value="${choice}"]`);
        await p.click("form[data-consent-settings] button[type=submit]");
      }

      const checked = (p: Page): Promise<string | undefined> =>
        p.$eval(
          "form[data-consent-settings]",
          (f) =>
            f.querySelector<HTMLInputElement>("input:checked")?.value ??
            undefined,
        );

      const storedRecord = (p: Page): Promise<unknown> =>
        p.evaluate(
          (k: string): unknown => JSON.parse(localStorage.getItem(k) ?? "null"),
          CONSENT_STORAGE_KEY,
        );

      it("lists every storage key the site writes", async () => {
        const p = await openConsent({ path: "/cookies/" });

        expect(await listed(p)).toEqual(expect.arrayContaining(KEYS));

        /* And nothing the site actually wrote is missing from the list:
           answer the banner, flip the theme and let the footer island
           cache, then compare. */
        await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });
        await choose(p, "essential");

        const clicked = await p.evaluate(() => {
          const toggle = [
            ...document.querySelectorAll<HTMLElement>(".theme-toggle"),
          ].find((t) => t.offsetParent !== null);

          toggle?.click();
          return toggle !== undefined;
        });

        expect(clicked, "no visible theme toggle to click").toBe(true);

        const written = await p.evaluate(() => Object.keys(localStorage));

        /* The flip really wrote, so the subset check below has the
           theme key in it to answer for. */
        expect(written).toContain(THEME_STORAGE_KEY);
        expect(written).toContain(CONSENT_STORAGE_KEY);
        expect(KEYS).toEqual(expect.arrayContaining(written));
      });

      it("the settings radios are drawn in the house style, ink ring and accent dot, and fall back to the system control in forced colors", async () => {
        const p = await openConsent({ path: "/cookies/" });

        for (const theme of ["light", "dark"] as const) {
          await p.evaluate((t: string) => {
            if (t === "dark") document.documentElement.dataset.theme = "dark";
            else delete document.documentElement.dataset.theme;
          }, theme);

          const look = await p.$$eval(
            "form[data-consent-settings] input[type=radio]",
            (radios) => {
              const probe = document.createElement("span");

              probe.style.color = "var(--accent-1-ink)";
              probe.style.borderColor = "var(--ink)";
              document.body.append(probe);

              const want = getComputedStyle(probe);

              const out = radios.map((r) => {
                const cs = getComputedStyle(r);
                const dot = getComputedStyle(r, "::before");

                return {
                  value: r.value,
                  checked: r.checked,
                  appearance: cs.appearance,
                  ring: cs.borderTopColor === want.borderTopColor,
                  round: cs.borderTopLeftRadius,
                  dot: dot.backgroundColor === want.color,
                  drawn:
                    dot.content === '""' &&
                    parseFloat(dot.width) > 0 &&
                    parseFloat(dot.height) > 0,
                  shown:
                    dot.transform === "none" ||
                    dot.transform === "matrix(1, 0, 0, 1, 0, 0)",
                };
              });

              probe.remove();

              return out;
            },
          );

          /* The checked radio shows its dot and the unchecked one hides
             it, so the dot really follows the choice. */
          expect(look, theme).toEqual([
            {
              value: "all",
              checked: false,
              appearance: "none",
              ring: true,
              round: "50%",
              dot: true,
              drawn: true,
              shown: false,
            },
            {
              value: "essential",
              checked: true,
              appearance: "none",
              ring: true,
              round: "50%",
              dot: true,
              drawn: true,
              shown: true,
            },
          ]);
        }

        /* Puppeteer's emulateMediaFeatures refuses forced-colors; the
           protocol call underneath takes it. */
        const cdp = await p.createCDPSession();

        await cdp.send("Emulation.setEmulatedMedia", {
          features: [{ name: "forced-colors", value: "active" }],
        });

        expect(
          await p.$eval(
            'form[data-consent-settings] input[value="essential"]',
            (r) => getComputedStyle(r).appearance,
          ),
        ).toBe("auto");
      });

      it("the privacy page links to the cookies page", async () => {
        const p = await openConsent({ path: "/privacy/" });

        expect(await p.$('main a[href="/cookies/"]')).not.toBeNull();
      });

      it("the settings save all and essential and fire consentchange", async () => {
        const p = await openConsent({ path: "/cookies/" });

        await p.evaluate(() => {
          const w = window as unknown as { seen: unknown[] };

          w.seen = [];

          document.addEventListener("consentchange", (e) => {
            w.seen.push((e as CustomEvent<unknown>).detail);
          });
        });

        expect(await checked(p)).toBe("essential");

        await settingsSave(p, "all");
        expect(await consentState(p)).toBe("all");
        await waitHidden(p);

        expect(
          await p.$eval("[data-consent-saved]", (s) => s.textContent.trim()),
        ).toBe("Your cookie settings were saved.");

        await settingsSave(p, "essential");
        expect(await consentState(p)).toBe("essential");
        expect(await storedRecord(p)).toMatchObject({ choice: "essential" });

        expect(
          await p.evaluate(
            () => (window as unknown as { seen: unknown[] }).seen,
          ),
        ).toEqual(["all", "essential"]);
      });

      it("a stored all shows checked and is withdrawn by saving Essential only", async () => {
        const all = JSON.stringify({ choice: "all", version: 1, date: "x" });
        const p = await openConsent({ path: "/cookies/", stored: all });

        expect(await checked(p)).toBe("all");

        await settingsSave(p, "essential");
        expect(await consentState(p)).toBe("essential");
        expect(await storedRecord(p)).toMatchObject({ choice: "essential" });
      });

      it("under GPC the page says so, starts at Essential only and can still save all", async () => {
        const p = await openConsent({ path: "/cookies/", gpc: true });

        expect(
          await p.$eval("[data-consent-gpc]", (g) => (g as HTMLElement).hidden),
        ).toBe(false);

        expect(await checked(p)).toBe("essential");

        await settingsSave(p, "all");
        expect(await consentState(p)).toBe("all");

        expect(await storedRecord(p)).toMatchObject({
          choice: "all",
          gpc: true,
        });
      });
    });

    for (const path of ["/", "/privacy/", "/cookies/"]) {
      for (const theme of ["light", "dark"] as const) {
        it(`has no WCAG 2.2 AA violations on ${path} in ${theme} with the banner open, then the confirmation`, async () => {
          const p = await openConsent({ path });

          await p.evaluate((t: string) => {
            if (t === "dark") document.documentElement.dataset.theme = "dark";
            else delete document.documentElement.dataset.theme;
          }, theme);

          await settleFrames(p);

          const shown = await runAxe(p);

          expect(shown, report(`${theme} banner open`, shown)).toEqual([]);

          await choose(p, "all");

          const confirmed = await runAxe(p);

          expect(confirmed, report(`${theme} confirmation`, confirmed)).toEqual(
            [],
          );
        }, 120_000);
      }
    }

    it("has no WCAG 2.2 AA violations at phone width with the banner open, then the confirmation, both themes", async () => {
      for (const theme of ["light", "dark"] as const) {
        const p = await openConsent({ phone: true });

        await p.evaluate((t: string) => {
          if (t === "dark") document.documentElement.dataset.theme = "dark";
          else delete document.documentElement.dataset.theme;
        }, theme);

        await settleFrames(p);

        const shown = await runAxe(p);

        expect(shown, report(`phone ${theme} banner open`, shown)).toEqual([]);

        await choose(p, "all");

        const confirmed = await runAxe(p);

        expect(
          confirmed,
          report(`phone ${theme} confirmation`, confirmed),
        ).toEqual([]);

        await p.close();
        page = undefined;
      }
    }, 120_000);

    it("under reduced motion Hide takes the banner away at once, without the exit slide", async () => {
      const p = await openConsent({ animate: true });

      await p.emulateMediaFeatures([
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);

      await choose(p, "essential");

      /* Hidden within the same task as the click: no is-leaving class
         was ever put on and no 220ms timer stands between. */
      const after = await p.evaluate(() => {
        const banner = document.querySelector<HTMLElement>(
          "[data-consent-banner]",
        );

        const hide = document.querySelector<HTMLElement>("[data-consent-hide]");
        let leaving = false;

        if (banner) {
          new MutationObserver(() => {
            if (banner.classList.contains("is-leaving")) leaving = true;
          }).observe(banner, { attributes: true });
        }

        hide?.click();

        return new Promise<{ hidden: boolean; leaving: boolean }>((resolve) => {
          queueMicrotask(() => {
            resolve({ hidden: banner?.hidden ?? false, leaving });
          });
        });
      });

      expect(after).toEqual({ hidden: true, leaving: false });
    });
  });

  /* What a reader does that the tests above never did: the theme
     toggle in a real click, every overlay by keyboard and under axe,
     the reduced-motion and forced-colors paths, and the components
     nothing opened in a browser yet. */
  describe("reader paths", () => {
    async function paint(p: Page, theme: "light" | "dark"): Promise<void> {
      await p.evaluate(async (t: string) => {
        if (t === "dark") document.documentElement.dataset.theme = "dark";
        else delete document.documentElement.dataset.theme;

        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
        });
      }, theme);
    }

    const focusIn = (p: Page, sel: string): Promise<boolean> =>
      p.evaluate(
        (s: string) =>
          document.querySelector(s)?.contains(document.activeElement) ?? false,
        sel,
      );

    const focused = (p: Page, sel: string): Promise<boolean> =>
      p.evaluate(
        (s: string) => document.activeElement === document.querySelector(s),
        sel,
      );

    /* The theme toggle lives in the Palette panel, so the knob opens
       first; the click is a real pointer click on the button. */
    it("clicking the theme toggle flips the theme, its label, and the stored choice", async () => {
      const p = await open();

      await p.click(".site-knob > summary");

      await p.waitForSelector(".site-knob[open] .theme-toggle", {
        visible: true,
      });

      const read = (): Promise<{
        theme: string;
        stored: string | null;
        label: string | null;
      }> =>
        p.evaluate(
          (k: string) => ({
            theme:
              document.documentElement.dataset.theme === "dark"
                ? "dark"
                : "light",
            stored: localStorage.getItem(k),
            label:
              document
                .querySelector(".site-knob .theme-toggle")
                ?.getAttribute("aria-label") ?? null,
          }),
          THEME_STORAGE_KEY,
        );

      const start = await read();
      const startSurface = await surfaceColor(p);
      const other = start.theme === "light" ? "dark" : "light";

      const labelFor = (t: string): string =>
        t === "dark" ? "Switch to light mode" : "Switch to dark mode";

      expect(start.label).toBe(labelFor(start.theme));

      await p.click(".site-knob .theme-toggle");

      expect(await read()).toEqual({
        theme: other,
        stored: other,
        label: labelFor(other),
      });

      expect(await surfaceColor(p), "the page never repainted").not.toBe(
        startSurface,
      );

      await p.click(".site-knob .theme-toggle");

      expect(await read()).toEqual({
        theme: start.theme,
        stored: start.theme,
        label: labelFor(start.theme),
      });
    }, 30_000);

    it("a stored dark theme paints from the head stamp, before any module script runs", async () => {
      if (!browser) throw new Error("no browser (beforeAll failed)");
      const p = await desktopPage(browser);
      page = p;

      /* A light system preference, so only the stored choice can make
         the page dark. */
      await p.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: "light" },
      ]);

      let blocked = 0;

      await isolate(p, "fixture", (req) => {
        if (
          req.resourceType() !== "script" ||
          !req.url().includes("/_astro/")
        ) {
          return false;
        }

        blocked += 1;
        void req.abort();
        return true;
      });

      /* Registered after isolate's clear, so it runs after it. */
      await p.evaluateOnNewDocument((k: string) => {
        localStorage.setItem(k, "dark");
      }, THEME_STORAGE_KEY);

      await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

      expect(blocked, "no module script was blocked").toBeGreaterThan(0);

      expect(
        await p.evaluate(() => document.documentElement.dataset.theme),
      ).toBe("dark");
    }, 30_000);

    describe("keyboard", () => {
      it("the lightbox opens on Enter, keeps focus inside, and Escape hands it back", async () => {
        const p = await open();
        const LINK = "a.lightbox-link[data-lb-original]";

        await p.$eval(LINK, (a) => {
          a.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await p.focus(LINK);
        await p.keyboard.press("Enter");
        await p.waitForSelector("dialog.lb-dialog[open]");

        expect(await focusIn(p, "dialog.lb-dialog")).toBe(true);

        /* Past every control in the dialog and around again: focus
           never lands on the page behind it. */
        const strays: string[] = [];

        for (let i = 0; i < 12; i++) {
          await p.keyboard.press("Tab");

          const where = await p.evaluate(() => {
            const a = document.activeElement;
            const d = document.querySelector("dialog.lb-dialog");
            if (!a || a === document.body || d?.contains(a)) return "";
            return `${a.tagName.toLowerCase()}.${a.getAttribute("class") ?? ""}`;
          });

          if (where) strays.push(where);
        }

        expect(strays).toEqual([]);

        await p.keyboard.press("Escape");

        await p.waitForFunction(
          () => !document.querySelector("dialog.lb-dialog[open]"),
        );

        expect(await focused(p, LINK)).toBe(true);
      }, 30_000);

      it("the mobile menu opens from the keyboard, Escape closes it, and focus returns to its button", async () => {
        const p = await openAt(390, 844);

        await p.focus(".menu-toggle");
        await p.keyboard.press("Enter");

        expect(
          await p.evaluate(() => ({
            open:
              document
                .getElementById("primary-menu")
                ?.classList.contains("open") ?? false,
            expanded: document
              .querySelector(".menu-toggle")
              ?.getAttribute("aria-expanded"),
          })),
        ).toEqual({ open: true, expanded: "true" });

        /* The first menu link is next in the tab order. */
        await p.keyboard.press("Tab");
        expect(await focusIn(p, "#primary-menu")).toBe(true);

        await p.keyboard.press("Escape");

        expect(
          await p.evaluate(
            () =>
              document
                .getElementById("primary-menu")
                ?.classList.contains("open") ?? true,
          ),
        ).toBe(false);

        expect(await focused(p, ".menu-toggle")).toBe(true);
        await closePage(p);
      }, 30_000);

      it("the search flyout opens from the keyboard into its field, submits on Enter, and Escape closes it", async () => {
        const p = await openAt(1440, 900);

        await p.focus(".navigation-search-icon");
        await p.keyboard.press("Enter");

        await p.waitForFunction(() =>
          document
            .querySelector(".navigation-search-wrap")
            ?.classList.contains("search-open"),
        );

        expect(await focused(p, ".site-header .search-field")).toBe(true);

        await p.keyboard.press("Escape");

        expect(
          await p.$eval(".navigation-search-wrap", (w) =>
            w.classList.contains("search-open"),
          ),
        ).toBe(false);

        expect(await focused(p, ".navigation-search-icon")).toBe(true);

        /* Reopened, typed into and sent, all from the keyboard. */
        await p.keyboard.press("Enter");
        await p.keyboard.type("keys");

        await Promise.all([
          p.waitForNavigation({ waitUntil: "networkidle0" }),
          p.keyboard.press("Enter"),
        ]);

        const landed = new URL(p.url());
        expect(`${landed.pathname}${landed.search}`).toBe("/search/?s=keys");
        await closePage(p);
      }, 30_000);

      it("the palette knob opens from the keyboard, its controls take focus, and Escape closes it back onto the knob", async () => {
        const p = await open();

        await p.focus(".site-knob > summary");
        await p.keyboard.press("Enter");

        expect(await p.$(".site-knob[open]")).not.toBeNull();

        await p.keyboard.press("Tab");
        expect(await focusIn(p, ".site-toolbar-body")).toBe(true);

        await p.keyboard.press("Escape");

        expect(await p.$(".site-knob[open]")).toBeNull();
        expect(await focused(p, ".site-knob > summary")).toBe(true);
      }, 30_000);

      it("the plate frame's corner box opens the plate modal from the keyboard, focus stays inside, and Escape returns it", async () => {
        const p = await open();
        const CORNER = "#components .plate-frame-corner";

        await p.$eval(CORNER, (c) => {
          c.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await p.focus(CORNER);
        await p.keyboard.press("Enter");
        await p.waitForSelector("dialog[open]");

        expect(
          await p.$eval("dialog[open]", (d) => d.getAttribute("aria-label")),
        ).toBe("Plate frame sample");

        expect(await focusIn(p, "dialog[open]")).toBe(true);

        for (let i = 0; i < 6; i++) {
          await p.keyboard.press("Tab");

          expect(
            await p.evaluate(() => {
              const a = document.activeElement;
              return (
                !a ||
                a === document.body ||
                (document.querySelector("dialog[open]")?.contains(a) ?? false)
              );
            }),
            `Tab ${String(i + 1)} left the modal`,
          ).toBe(true);
        }

        await p.keyboard.press("Escape");
        await p.waitForFunction(() => !document.querySelector("dialog[open]"));
        expect(await focused(p, CORNER)).toBe(true);
      }, 30_000);
    });

    describe("axe in open states", () => {
      const both = ["light", "dark"] as const;

      async function audit(p: Page, label: string): Promise<void> {
        for (const theme of both) {
          await paint(p, theme);
          const violations = await runAxe(p);

          expect(violations, report(`${theme}, ${label}`, violations)).toEqual(
            [],
          );
        }
      }

      it("has no WCAG 2.2 AA violations with the mobile menu open", async () => {
        const p = await openAt(390, 844);

        await p.click(".menu-toggle");
        await p.waitForSelector("#primary-menu.open");
        await audit(p, "mobile menu open");
        await closePage(p);
      }, 120_000);

      it("has no WCAG 2.2 AA violations with the search flyout open", async () => {
        const p = await openAt(1440, 900);

        await openSearch(p);
        await audit(p, "search flyout open");
        await closePage(p);
      }, 120_000);

      it("has no WCAG 2.2 AA violations with the palette panel open", async () => {
        const p = await open();

        await p.click(".site-knob > summary");
        await p.waitForSelector(".site-knob[open] .site-toolbar-body");
        await audit(p, "palette panel open");
      }, 120_000);

      it("has no WCAG 2.2 AA violations with the lightbox open", async () => {
        const p = await open();

        await p.click("a.lightbox-link[data-lb-original]");
        await p.waitForSelector("dialog.lb-dialog[open]");
        await audit(p, "lightbox open");
      }, 120_000);

      it("has no WCAG 2.2 AA violations with the plate frame's modal open", async () => {
        const p = await open();

        await p.click("#components .plate-frame-corner");
        await p.waitForSelector("dialog[open]");
        await audit(p, "plate modal open");
      }, 120_000);

      for (const path of [
        "/",
        "/privacy/",
        "/cookies/",
        "/terms/",
        "/accessibility/",
        "/search/?s=sample",
        "/2026/09/01/sample-published/",
        "/not-a-real-page/",
      ]) {
        it(`has no WCAG 2.2 AA violations at phone width on ${path}, both themes`, async () => {
          if (!browser) throw new Error("no browser (beforeAll failed)");
          const p = await phonePage(browser);
          page = p;

          await isolate(p);
          await stillGoto(p, path);
          await audit(p, `phone ${path}`);
        }, 120_000);
      }
    });

    describe("reduced motion", () => {
      it("the page scrolls instantly under reduced motion and smoothly otherwise", async () => {
        const p = await open({ animate: true });

        const behavior = (): Promise<string> =>
          p.evaluate(
            () => getComputedStyle(document.documentElement).scrollBehavior,
          );

        expect(await behavior()).toBe("smooth");

        await p.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);

        expect(await behavior()).toBe("auto");
      });

      it("the scroll-to-top button has no transition under reduced motion", async () => {
        const p = await open({ animate: true });

        const durations = (): Promise<string[]> =>
          p.$eval("#scroll-to-top", (b) =>
            getComputedStyle(b)
              .transitionDuration.split(",")
              .map((d) => d.trim()),
          );

        /* It moves when motion is allowed, so the reduced read below is
           a real change, not a button that never animates. */
        expect((await durations()).some((d) => d !== "0s")).toBe(true);

        await p.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);

        expect(new Set(await durations())).toEqual(new Set(["0s"]));
      });

      it("the popout's phone sheet has no entrance animation under reduced motion", async () => {
        if (!browser) throw new Error("no browser (beforeAll failed)");
        const p = await phonePage(browser);
        page = p;

        await isolate(p);

        await p.emulateMediaFeatures([
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);

        await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

        await p.$eval("#demo-popout-1", (t) => {
          t.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await p.click("#demo-popout-1");
        await p.waitForSelector("dialog.popout[open]");

        expect(
          await p.$eval("dialog.popout", (d) => ({
            modal: d.matches(":modal"),
            animation: getComputedStyle(d).animationName,
          })),
        ).toEqual({ modal: true, animation: "none" });
      }, 30_000);
    });

    describe("forced colors", () => {
      async function forced(p: Page): Promise<void> {
        const cdp = await p.createCDPSession();

        await cdp.send("Emulation.setEmulatedMedia", {
          features: [{ name: "forced-colors", value: "active" }],
        });
      }

      /* The ticks are a gradient over the bar, which forced colors may
         flatten. The documented fallback is the value itself: the fill
         stays a system Highlight bar sized to the share, with the bar's
         own border around it, so the amount reads without the ticks.
         Written against the Meter as it stands. */
      it("a segmented Meter still reads its amount in forced colors", async () => {
        const p = await open();

        await forced(p);

        const m = await p.$eval(
          "#components [role='meter'][aria-label='Sample progress']",
          (el) => {
            const fill = el.querySelector(".meter-fill");
            const cs = getComputedStyle(el);

            return {
              border: cs.borderTopStyle,
              borderWidth: parseFloat(cs.borderTopWidth),
              share: fill
                ? fill.getBoundingClientRect().width / el.clientWidth
                : -1,
              fillColor: fill ? getComputedStyle(fill).backgroundColor : "",
              barColor: cs.backgroundColor,
            };
          },
        );

        expect(m.border).toBe("solid");
        expect(m.borderWidth).toBeGreaterThan(0);
        expect(m.share).toBeGreaterThan(0.29);
        expect(m.share).toBeLessThan(0.31);
        expect(m.fillColor).not.toBe(m.barColor);
      });

      /* Forced colors may drop the corner strokes (patterns.css says
         so); what must survive is the plate and its corner box, a
         bordered control a reader can still find and press. */
      it("the plate frame keeps its plate and a bordered corner box in forced colors", async () => {
        const p = await open();

        await forced(p);

        const f = await p.$eval("#components .plate-frame", (frame) => {
          const corner = frame.querySelector(".plate-frame-corner");
          const plate = frame.querySelector(".plate-frame-plate");
          const c = corner ? getComputedStyle(corner) : null;
          const r = corner?.getBoundingClientRect();

          return {
            plate: (plate?.getBoundingClientRect().width ?? 0) > 0,
            corner: (r?.width ?? 0) >= 24 && (r?.height ?? 0) >= 24,
            border: c?.borderTopStyle ?? "",
            borderWidth: parseFloat(c?.borderTopWidth ?? "0"),
          };
        });

        expect(f.plate).toBe(true);
        expect(f.corner).toBe(true);
        expect(f.border).toBe("solid");
        expect(f.borderWidth).toBeGreaterThan(0);
      });

      it("the keyboard focus ring still draws in forced colors", async () => {
        const p = await open();

        await forced(p);
        await p.keyboard.press("Tab");

        const ring = await p.evaluate(() => {
          const a = document.activeElement;
          if (!a || a === document.body) return null;
          const cs = getComputedStyle(a);

          return {
            visible: a.matches(":focus-visible"),
            style: cs.outlineStyle,
            width: parseFloat(cs.outlineWidth),
          };
        });

        expect(ring).not.toBeNull();
        expect(ring?.visible).toBe(true);
        expect(ring?.style).not.toBe("none");
        expect(ring?.width).toBeGreaterThan(0);
      });

      it("the toc's current link stays distinguishable in forced colors", async () => {
        const p = await openAt(1440, 900);

        await forced(p);

        await p.evaluate(() => {
          location.hash = "#components";
        });

        await p.waitForSelector('[data-toc] a[aria-current="true"]');

        const looks = await p.$$eval("[data-toc] .toc-links a", (links) =>
          links.map((a) => {
            const cs = getComputedStyle(a);

            return {
              current: a.getAttribute("aria-current") === "true",
              mark: `${cs.fontWeight}|${cs.borderLeftColor}|${cs.borderLeftWidth}|${cs.textDecorationLine}`,
            };
          }),
        );

        const current = looks.filter((l) => l.current);
        const others = looks.filter((l) => !l.current);

        expect(current).toHaveLength(1);
        expect(others.length).toBeGreaterThan(0);

        for (const o of others) {
          expect(o.mark).not.toBe(current[0].mark);
        }

        await closePage(p);
      });
    });

    describe("components", () => {
      it("Pagination is a named nav with the current page marked and prev and next linked", async () => {
        const p = await open();

        const nav = await p.$eval("#components nav.pagination", (n) => ({
          label: n.getAttribute("aria-label"),
          numbers: [...n.querySelectorAll(".page-numbers")]
            .filter((e) => !e.matches(".prev, .next"))
            .map((e) => ({
              text: e.textContent.trim(),
              link: e.tagName === "A",
              current: e.getAttribute("aria-current"),
            })),
          prev: n.querySelector("a.prev")?.textContent.trim(),
          next: n.querySelector("a.next")?.textContent.trim(),
          small: [...n.querySelectorAll("a, span.page-numbers")].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width < 24 || r.height < 24;
          }).length,
        }));

        expect(nav).toEqual({
          label: "Posts pagination",
          numbers: [
            { text: "1", link: true, current: null },
            { text: "2", link: false, current: "page" },
            { text: "3", link: true, current: null },
            { text: "4", link: true, current: null },
          ],
          prev: "Previous",
          next: "Next",
          small: 0,
        });
      });

      it("a CategoryCard is one link with its image and its name on a chip", async () => {
        const p = await open();

        const cards = await p.$$eval(
          "#components .demo-card-grid .category-single",
          (els) =>
            els.map((a) => {
              const img = a.querySelector(".category-img");
              const r = img?.getBoundingClientRect();

              return {
                tag: a.tagName,
                href: a.getAttribute("href"),
                name: a.querySelector(".category-label")?.textContent.trim(),
                image: img ? getComputedStyle(img).backgroundImage : "none",
                sized: (r?.width ?? 0) > 0 && (r?.height ?? 0) > 0,
              };
            }),
        );

        expect(cards.map((c) => c.name)).toEqual(["Sample", "Demo"]);

        for (const c of cards) {
          expect(c.tag).toBe("A");
          expect(c.href).toBe("#");
          expect(c.image).toMatch(/^url\(/);
          expect(c.sized).toBe(true);
        }
      });

      it("a Quote is a blockquote with its attribution right-aligned under it", async () => {
        const p = await open();

        const q = await p.$eval("#components blockquote", (b) => {
          const foot = b.querySelector("footer.quote-attribution");

          return {
            text: b.firstChild?.textContent?.trim() ?? "",
            by: foot?.textContent.trim().replace(/\s+/g, " "),
            align: foot ? getComputedStyle(foot).textAlign : "",
          };
        });

        expect(q).toEqual({
          text: "A quoted line, with an attribution footer.",
          by: "~ Demo Author, 2026",
          align: "right",
        });
      });

      it("a numbered Walkthrough is a list of steps, each chip showing its number", async () => {
        const p = await open();

        const w = await p.$eval("#components ol.walkthrough", (ol) => ({
          role: ol.getAttribute("role"),
          marker: getComputedStyle(ol).listStyleType,
          chips: [...ol.querySelectorAll(":scope > li .step-media")].map(
            (m) => {
              const cs = getComputedStyle(m, "::before");
              return { display: cs.display, width: parseFloat(cs.width) };
            },
          ),
          numbers: [...ol.querySelectorAll(":scope > li")].map((li) =>
            getComputedStyle(li).counterIncrement.trim(),
          ),
        }));

        expect(w.role).toBe("list");
        expect(w.marker).toBe("none");
        expect(w.chips).toHaveLength(3);

        for (const c of w.chips) {
          expect(c.display).not.toBe("none");
          expect(c.width).toBe(28);
        }

        expect(w.numbers).toEqual(Array(3).fill("walkthrough-step 1"));
      });

      /* Safari with VoiceOver stops announcing a list as one once its
         markers are gone, unless it sits in a nav; role="list" restores
         it. The Patterns specimen sits in .prose, whose own list rules
         must leave it alone. */
      it("every list without markers is a .list-plain, with role list outside a nav", async () => {
        const p = await open();

        const bare = await p.$$eval("ul, ol", (lists) =>
          lists
            .filter((l) => getComputedStyle(l).listStyleType === "none")
            .filter(
              (l) =>
                !l.classList.contains("list-plain") ||
                (!l.closest("nav") && l.getAttribute("role") !== "list"),
            )
            .map((l) => l.outerHTML.slice(0, 80)),
        );

        expect(bare).toEqual([]);

        const specimen = await p.$eval(
          'section[aria-label="Patterns"] .list-plain',
          (l) => {
            const cs = getComputedStyle(l);
            return [cs.listStyleType, cs.margin, cs.padding];
          },
        );

        expect(specimen).toEqual(["none", "0px", "0px"]);
      });

      it("a mark is solid in the first accent, or the second by class, and takes no room", async () => {
        const p = await open();

        const marks = await p.$eval("[data-demo-mark]", (cell) => {
          /* What each token computes to here, through a probe. */
          const color = (token: string) => {
            const probe = document.createElement("i");
            probe.style.color = `var(${token})`;
            cell.append(probe);
            const value = getComputedStyle(probe).color;
            probe.remove();
            return value;
          };

          const look = (el: Element | null) => {
            if (!el) return null;
            const cs = getComputedStyle(el);
            return [cs.backgroundColor, cs.color, cs.padding, cs.borderWidth];
          };

          return {
            seen: [
              look(cell.querySelector("mark:not([class])")),
              look(cell.querySelector(".mark-accent-2")),
            ],
            want: ["1", "2"].map((n) => [
              color(`--accent-${n}`),
              color(`--on-accent-${n}`),
              "0px",
              "0px",
            ]),
          };
        });

        expect(marks.seen).toEqual(marks.want);
        expect(marks.seen[0]).not.toEqual(marks.seen[1]);
      });

      it("a grouped LinkListWidget folds each group's links behind its own toggle", async () => {
        const p = await open();

        const read = () =>
          p.$$eval("[data-demo-link-tree] .link-group", (groups) =>
            groups.map((g) => {
              const details = g.querySelector("details");
              const summary = g.querySelector("summary");
              const box = summary?.getBoundingClientRect();

              return {
                open: details?.open,
                /* The group's own link stays up when the group is shut. */
                link: g.querySelector(":scope > a")?.checkVisibility(),
                linkInToggle: summary?.querySelector("a") !== null,
                name: summary?.textContent.trim(),
                child: details?.querySelector("a")?.checkVisibility(),
                target: Math.min(box?.width ?? 0, box?.height ?? 0) >= 24,
              };
            }),
          );

        const first = {
          link: true,
          linkInToggle: false,
          name: "2026 months",
          target: true,
        };

        const second = { ...first, name: "2025 months" };

        expect(await read()).toEqual([
          { ...first, open: true, child: true },
          { ...second, open: false, child: false },
        ]);

        /* Both can be open at once, and the keyboard opens them. */
        await p.focus("[data-demo-link-tree] .link-group:last-child summary");
        await p.keyboard.press("Enter");

        expect(await read()).toEqual([
          { ...first, open: true, child: true },
          { ...second, open: true, child: true },
        ]);
      });

      it("a group's links step in from its own link, by --link-group-indent", async () => {
        const p = await open();

        const step = () =>
          p.$eval("[data-demo-link-tree] .link-group", (g) => {
            const x = (sel: string) =>
              g.querySelector(sel)?.getBoundingClientRect().left ?? NaN;

            return Math.round(x("details a") - x(":scope > a"));
          });

        expect(await step()).toBe(16);

        await p.$eval("[data-demo-link-tree]", (el) => {
          (el as HTMLElement).style.setProperty("--link-group-indent", "40px");
        });

        expect(await step()).toBe(40);
      });

      it("a LinkListWidget heads a list of links with their counts", async () => {
        const p = await open();

        const widget = await p.$$eval("#components .widget", (els) => {
          const w = els.find(
            (e) =>
              e.querySelector(".widget-title")?.textContent.trim() ===
              "Sample links",
          );

          return w
            ? {
                heading: w.querySelector(".widget-title")?.tagName,
                items: [...w.querySelectorAll("li")].map((li) => ({
                  text: li.textContent.trim().replace(/\s+/g, " "),
                  link: li.querySelector("a")?.getAttribute("href") ?? null,
                })),
              }
            : null;
        });

        expect(widget).toEqual({
          heading: "H5",
          items: [
            { text: "Item one (3)", link: "#" },
            { text: "Item two (1)", link: "#" },
            { text: "Item three", link: "#" },
          ],
        });
      });

      it("a code block's copy button copies the code and says so", async () => {
        if (!browser) throw new Error("no browser (beforeAll failed)");

        await browser.defaultBrowserContext().setPermission(
          ORIGIN,
          { permission: { name: "clipboard-read" }, state: "granted" },
          {
            permission: { name: "clipboard-write" },
            state: "granted",
          },
        );

        const p = await open();
        const BTN = ".code-island-bar .code-copy";

        await p.$eval(BTN, (b) => {
          b.scrollIntoView({ block: "center", behavior: "instant" });
        });

        const before = await p.$eval(BTN, (b) => b.textContent);
        await p.click(BTN);

        await p.waitForFunction(
          (sel: string, was: string) =>
            document.querySelector(sel)?.textContent !== was,
          { timeout: 5000 },
          BTN,
          before,
        );

        const got = await p.evaluate(async (sel: string) => {
          const btn = document.querySelector(sel);
          const pre = btn?.closest(".code-island-bar")?.nextElementSibling;

          return {
            label: btn?.textContent,
            code: pre?.textContent ?? "",
            clipboard: await navigator.clipboard.readText(),
          };
        }, BTN);

        expect(got.label).toBe("COPIED");
        expect(got.code.length).toBeGreaterThan(0);
        expect(got.clipboard).toBe(got.code);
      }, 30_000);

      it("a Show code disclosure opens from the keyboard and copies its own block", async () => {
        if (!browser) throw new Error("no browser (beforeAll failed)");

        await browser.defaultBrowserContext().setPermission(
          ORIGIN,
          { permission: { name: "clipboard-read" }, state: "granted" },
          {
            permission: { name: "clipboard-write" },
            state: "granted",
          },
        );

        const p = await open();
        const SUMMARY = "details.demo-show-code > summary";
        const BTN = "details.demo-show-code[open] .code-island-bar .code-copy";

        const reachable = await p.$eval(SUMMARY, (s) => {
          s.scrollIntoView({ block: "center", behavior: "instant" });
          s.focus();

          return s.tabIndex >= 0 && document.activeElement === s;
        });

        expect(reachable).toBe(true);

        await p.keyboard.press("Enter");

        expect(
          await p.$eval("details.demo-show-code", (d) =>
            d.hasAttribute("open"),
          ),
        ).toBe(true);

        await p.click(BTN);

        await p.waitForFunction(
          (sel: string) =>
            document.querySelector(sel)?.textContent === "COPIED",
          { timeout: 5000 },
          BTN,
        );

        const got = await p.evaluate(async (sel: string) => {
          const btn = document.querySelector(sel);
          const pre = btn?.closest(".code-island-bar")?.nextElementSibling;
          const install = document.querySelector(".code-island-bar + pre");

          return {
            code: pre?.textContent ?? "",
            install: install?.textContent ?? "",
            clipboard: await navigator.clipboard.readText(),
          };
        }, BTN);

        /* The Windows clipboard hands multi-line text back with CRLF
           endings; the copied content is what matters. */
        const copied = got.clipboard.replaceAll("\r\n", "\n");

        expect(got.code.length).toBeGreaterThan(0);
        expect(copied).toBe(got.code);
        expect(copied).not.toBe(got.install);
      }, 30_000);

      /* The code box's own light and dark (owner, 2026-12-03): one
         press flips every block, every color reads, a stored choice
         paints before any script, and the site theme stays out of it. */
      const codeBoxes = (p: Page) =>
        p.evaluate(() =>
          [...document.querySelectorAll(".code-island-bar")].map((bar) => {
            const pre = bar.nextElementSibling;
            const toggle = bar.querySelector(".code-theme");

            const shown = (sel: string) =>
              toggle?.querySelector(sel)?.getBoundingClientRect().width ?? 0;

            return {
              bar: getComputedStyle(bar).backgroundColor,
              pre: pre ? getComputedStyle(pre).backgroundColor : "",
              label: toggle?.getAttribute("aria-label"),
              moon: shown(".mode-toggle-moon") > 0,
              sun: shown(".mode-toggle-sun") > 0,
            };
          }),
        );

      const pressCodeToggle = async (p: Page): Promise<void> => {
        await p.$eval(".code-island-bar .code-theme", (b) => {
          b.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await p.click(".code-island-bar .code-theme");
      };

      it("the code toggle flips every code block between dark and light", async () => {
        const p = await open();
        const dark = await codeBoxes(p);

        expect(dark.length).toBeGreaterThan(1);

        for (const box of dark) {
          expect(box).toEqual({
            bar: "rgb(27, 20, 12)",
            pre: "rgb(27, 20, 12)",
            label: "Switch code to light",
            moon: true,
            sun: false,
          });
        }

        await pressCodeToggle(p);

        for (const box of await codeBoxes(p)) {
          expect(box).toEqual({
            bar: "rgb(255, 255, 255)",
            pre: "rgb(255, 255, 255)",
            label: "Switch code to dark",
            moon: false,
            sun: true,
          });
        }

        await pressCodeToggle(p);
        expect(await codeBoxes(p)).toEqual(dark);
      }, 30_000);

      it("every color in the code box reads on its ground, dark and light, on both site themes", async () => {
        const p = await open();

        const read = () =>
          p.evaluate(() => {
            const out: { what: string; ink: string; ground: string }[] = [];

            for (const bar of document.querySelectorAll(".code-island-bar")) {
              const pre = bar.nextElementSibling;
              if (!pre) continue;
              const ground = getComputedStyle(pre).backgroundColor;
              const barGround = getComputedStyle(bar).backgroundColor;

              out.push({
                what: `label ${bar.textContent.trim().slice(0, 20)}`,
                ink: getComputedStyle(bar).color,
                ground: barGround,
              });

              for (const span of pre.querySelectorAll("span")) {
                if (!span.textContent.trim() || span.children.length) continue;

                out.push({
                  what: span.textContent.trim().slice(0, 20),
                  ink: getComputedStyle(span).color,
                  ground,
                });
              }
            }

            return out;
          });

        for (const theme of ["light", "dark"] as const) {
          await p.evaluate((t: string) => {
            if (t === "dark") document.documentElement.dataset.theme = "dark";
            else delete document.documentElement.dataset.theme;
          }, theme);

          for (const box of ["dark", "light"] as const) {
            await p.evaluate((b: string) => {
              if (b === "light") {
                document.documentElement.dataset.codeTheme = "light";
              } else {
                delete document.documentElement.dataset.codeTheme;
              }
            }, box);

            const colors = await read();
            expect(colors.length).toBeGreaterThan(20);

            const failing = colors
              .map((c) => ({ ...c, ratio: contrastRatio(c.ink, c.ground) }))
              .filter((c) => c.ratio < 4.5)
              .map((c) => `${c.what}: ${c.ratio.toFixed(2)}`);

            expect(failing, `${theme} site, ${box} code`).toEqual([]);
          }
        }
      }, 30_000);

      it("a stored light code choice paints from the head stamp, before any module script runs", async () => {
        if (!browser) throw new Error("no browser (beforeAll failed)");
        const p = await desktopPage(browser);
        page = p;
        let blocked = 0;

        await isolate(p, "fixture", (req) => {
          if (
            req.resourceType() !== "script" ||
            !req.url().includes("/_astro/")
          ) {
            return false;
          }

          blocked += 1;
          void req.abort();
          return true;
        });

        /* Registered after isolate's clear, so it runs after it. */
        await p.evaluateOnNewDocument((k: string) => {
          localStorage.setItem(k, "light");
        }, CODE_THEME_STORAGE_KEY);

        await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

        expect(blocked, "no module script was blocked").toBeGreaterThan(0);

        expect(
          await p.evaluate(() => ({
            stamp: document.documentElement.dataset.codeTheme,
            ground: getComputedStyle(
              document.querySelector("pre.astro-code") ?? document.body,
            ).backgroundColor,
          })),
        ).toEqual({ stamp: "light", ground: "rgb(255, 255, 255)" });
      }, 30_000);

      it("the code toggle and the site theme toggle leave each other alone", async () => {
        const p = await open();

        await pressCodeToggle(p);
        await p.click(".site-header .theme-toggle");

        const state = await p.evaluate(
          (themeKey: string, codeKey: string) => ({
            theme: document.documentElement.dataset.theme,
            code: document.documentElement.dataset.codeTheme,
            storedTheme: localStorage.getItem(themeKey),
            storedCode: localStorage.getItem(codeKey),
          }),
          THEME_STORAGE_KEY,
          CODE_THEME_STORAGE_KEY,
        );

        expect(state.code).toBe("light");
        expect(state.storedCode).toBe("light");

        expect(state.storedTheme).toBe(
          state.theme === "dark" ? "dark" : "light",
        );

        await pressCodeToggle(p);

        expect(
          await p.evaluate(() => document.documentElement.dataset.theme),
        ).toBe(state.theme);
      }, 30_000);

      /* Print (owner rules 2026-12-03). The screen never changes: every
         element's computed style is the same with the print rules there
         and with print.css's whole layer removed. In print mode each
         rule takes effect. */
      const screenLook = (p: Page) =>
        p.evaluate(() =>
          [...document.querySelectorAll("body *")].map((el) => {
            const s = getComputedStyle(el);
            const after = getComputedStyle(el, "::after").content;

            return [
              el.tagName,
              el.className,
              s.display,
              s.visibility,
              s.color,
              s.backgroundColor,
              s.fontSize,
              s.overflowX,
              s.breakInside,
              s.printColorAdjust,
              after,
            ].join("|");
          }),
        );

      const dropPrintRules = (p: Page) =>
        p.evaluate(() => {
          let dropped = 0;

          const walk = (list: CSSRuleList): void => {
            for (let i = list.length - 1; i >= 0; i--) {
              const rule = list[i];

              if (
                (rule instanceof CSSLayerBlockRule && rule.name === "print") ||
                (rule instanceof CSSMediaRule &&
                  /\bprint\b/.test(rule.media.mediaText))
              ) {
                const parent = rule.parentRule ?? rule.parentStyleSheet;
                if (parent && "deleteRule" in parent) parent.deleteRule(i);
                dropped += 1;
              } else if ("cssRules" in rule) {
                walk((rule as CSSGroupingRule).cssRules);
              }
            }
          };

          for (const sheet of document.styleSheets) walk(sheet.cssRules);
          return dropped;
        });

      it("printing leaves the screen untouched, light and dark", async () => {
        const p = await open();

        for (const theme of ["light", "dark"] as const) {
          await p.reload({ waitUntil: "networkidle0" });
          await stopMotion(p);

          await p.evaluate((t: string) => {
            if (t === "dark") document.documentElement.dataset.theme = "dark";
            else delete document.documentElement.dataset.theme;
          }, theme);

          const withPrint = await screenLook(p);

          expect(await dropPrintRules(p), "print rules found").toBeGreaterThan(
            0,
          );

          const withoutPrint = await screenLook(p);

          expect(withoutPrint.length).toBe(withPrint.length);

          const changed = withPrint.filter((row, i) => row !== withoutPrint[i]);
          expect(changed, `${theme} theme`).toEqual([]);
        }
      }, 60_000);

      it("in print the page is light, its controls and navigation hidden, its code light", async () => {
        const p = await open();

        await p.evaluate(() => {
          document.documentElement.dataset.theme = "dark";
        });

        await p.emulateMediaType("print");

        const got = await p.evaluate(() => {
          const shown = (sel: string) =>
            [...document.querySelectorAll(sel)].some(
              (el) => getComputedStyle(el).display !== "none",
            );

          const body = getComputedStyle(document.body);
          const pre = document.querySelector("pre.astro-code");

          return {
            ink: body.color,
            ground: getComputedStyle(document.documentElement)
              .getPropertyValue("--surface")
              .trim(),
            hidden: [
              "a.scroll-top",
              ".consent-banner",
              ".theme-toggle",
              ".menu-toggle",
              ".code-island-tools",
              ".site-knob",
              ".toc-panel",
              ".toc-inline-nav",
              ".footer-sitemap",
            ].filter(shown),
            copyright: shown(".site-info"),
            code: pre ? getComputedStyle(pre).backgroundColor : "",
          };
        });

        await p.emulateMediaType(undefined);

        expect(got).toEqual({
          ink: "rgb(64, 64, 64)",
          ground: "#ffffff",
          hidden: [],
          copyright: true,
          code: "rgb(255, 255, 255)",
        });
      }, 30_000);

      it("in print tables fit, a marked one prints smaller, boxes stay whole and marks keep their color", async () => {
        const p = await open();
        await p.emulateMediaType("print");

        const got = await p.evaluate(() => {
          const wide = document.querySelector(".print-compact");
          const table = wide?.querySelector("table");

          const plain = document.querySelector(
            ".table-scroll:not(.print-compact) table",
          );

          return {
            overflow: wide ? getComputedStyle(wide).overflowX : "",
            wideSize: table ? getComputedStyle(table).fontSize : "",
            fits:
              !!table && !!wide && table.scrollWidth <= wide.clientWidth + 1,
            plainSize: plain ? getComputedStyle(plain).fontSize : "",
            whole: [
              "pre.astro-code",
              "figure",
              "blockquote",
              ".rule-box",
              ".author-box",
            ].map((sel) => {
              const el = document.querySelector(sel);
              return el ? getComputedStyle(el).breakInside : "missing";
            }),
            marks: [".chip", ".draft-stamp", ".meter-fill"].map((sel) => {
              const el = document.querySelector(sel);
              return el ? getComputedStyle(el).printColorAdjust : "missing";
            }),
          };
        });

        await p.emulateMediaType(undefined);

        expect(got).toEqual({
          overflow: "visible",
          wideSize: "9.33333px",
          fits: true,
          plainSize: "12px",
          whole: Array(5).fill("avoid"),
          marks: Array(3).fill("exact"),
        });
      }, 30_000);

      it("in print a link to another site shows its address, other links none", async () => {
        const p = await open();
        await p.emulateMediaType("print");

        const after = (sel: string) =>
          p.$eval(sel, (a) => getComputedStyle(a, "::after").content);

        const external = await p.$eval("main a[data-print-href]", (a) => ({
          content: getComputedStyle(a, "::after").content,
          address: a.getAttribute("data-print-href") ?? "",
        }));

        const same = await after('main a[href^="/"]:not([href^="//"])');
        const page = await after('main a[href^="#"]');

        await p.emulateMediaType(undefined);

        expect(external.address).toMatch(/^[a-z0-9.-]+\.[a-z]+(\/|$)/);

        /* Chrome reports the attr() call or the text it resolves to. */
        expect(
          [external.address, "data-print-href"].some((s) =>
            external.content.includes(s),
          ),
          external.content,
        ).toBe(true);

        expect(same).toBe("none");
        expect(page).toBe("none");
      }, 30_000);

      it("the Icons grid draws every registry glyph and follows the theme", async () => {
        const p = await open();

        const drawn = await p.$$eval(
          "ul.demo-card-grid-icons > li[data-icon]",
          (items) =>
            items
              .filter((li) => li.querySelector("svg"))
              .map((li) => li.getAttribute("data-icon")),
        );

        expect(drawn).toEqual([...ICON_NAMES]);

        const ink = (): Promise<string> =>
          p.$eval(
            "ul.demo-card-grid-icons svg",
            (svg) => getComputedStyle(svg).stroke,
          );

        const before = await ink();

        await p.evaluate(() => {
          [...document.querySelectorAll<HTMLElement>(".theme-toggle")]
            .find((t) => t.offsetParent !== null)
            ?.click();
        });

        expect(await ink()).not.toBe(before);
      }, 30_000);

      it("clicking scroll-to-top brings the page back to the top", async () => {
        const p = await open();

        await p.evaluate(() => {
          window.scrollTo({ top: 3000, behavior: "instant" });
        });

        await p.waitForSelector("#scroll-to-top.show");
        await p.click("#scroll-to-top");

        await p.waitForFunction(() => window.scrollY === 0, {
          timeout: 5000,
        });

        expect(await p.evaluate(() => window.scrollY)).toBe(0);
      }, 30_000);
    });
  });
});
