/* Engine smoke: every demo page in Chromium, Firefox, and WebKit
   through Playwright, at a phone width. Playwright ships current
   engines, so this catches engine differences, not age: the stylelint
   preset's browser-floor lint is what holds the floor. A second block
   holds the page's image requests open to check the image loading
   state each engine paints, page and lightbox, and a third drives the
   overlays and controls in each. Gated behind
   BROWSER_TESTS=1 like browser.test.ts, and run through the site
   workspace's test:browser script for the same reason (startPreview
   spawns astro preview in the working directory). It needs no Chrome
   of its own (requireChrome: false), so CI runs it in Playwright's
   image, which has none. Locally it needs
   `npx playwright install chromium firefox webkit` once. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { THEME_STORAGE_KEY } from "../src/lib/theme-key";
import { CONSENT_STORAGE_KEY } from "../src/lib/consent-key";
import { chromium, firefox, webkit } from "playwright";
import type {
  Browser,
  BrowserContext,
  BrowserType,
  Page,
  Route,
} from "playwright";
import {
  startPreview,
  stopPreview,
} from "@half-built/tooling/test-kit/browser-server.ts";
import { setTheme } from "@half-built/tooling/test-kit/floor.mjs";

const enabled = process.env.BROWSER_TESTS === "1";

/* HB_PORT_OFFSET shifts every suite's fixed port so a second run
   (another worktree, another session) can share the machine. */
const PORT = Number(process.env.HB_PORT_OFFSET ?? 0) + 4329;
const ORIGIN = `http://localhost:${PORT}`;
const WIDTH = 390;

const PAGES = [
  "/",
  "/search/",
  "/privacy/",
  "/cookies/",
  "/accessibility/",
  "/terms/",
  "/2026/09/01/sample-published/",
  "/404.html",
];

const ENGINES: [string, BrowserType][] = [
  ["chromium", chromium],
  ["firefox", firefox],
  ["webkit", webkit],
];

const ECOSYSTEM_FIXTURE = readFileSync(
  new URL("./fixtures/ecosystem.json", import.meta.url),
  "utf-8",
);

/* The footer's ecosystem island fetches a live endpoint; the fixture
   keeps the run offline and deterministic. */
const routeEcosystem = (page: Page | BrowserContext): Promise<unknown> =>
  page.route("**/ecosystem.json", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: ECOSYSTEM_FIXTURE,
    }),
  );

describe.skipIf(!enabled)("engine smoke", () => {
  let server: ChildProcess | undefined;

  beforeAll(async () => {
    server = await startPreview(PORT, "/", { requireChrome: false });
  }, 90_000);

  afterAll(() => {
    stopPreview(server);
  });

  describe.each(ENGINES)("%s", (name, engine) => {
    let browser: Browser | undefined;

    beforeAll(async () => {
      browser = await engine.launch();
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
    });

    it.each(PAGES)(
      `${name} renders %s`,
      async (path) => {
        if (!browser) throw new Error(`no ${name} (beforeAll failed)`);

        const context = await browser.newContext({
          viewport: { width: WIDTH, height: 844 },
        });

        try {
          const page = await context.newPage();
          const errors: string[] = [];

          page.on("pageerror", (err) => errors.push(err.message));

          page.on("console", (msg) => {
            if (msg.type() === "error") errors.push(msg.text());
          });

          await routeEcosystem(page);

          await page.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle" });

          for (const selector of ["header", "main", "footer"]) {
            const box = await page.locator(selector).first().boundingBox();

            expect(box?.width, `${selector} width`).toBeGreaterThan(0);
            expect(box?.height, `${selector} height`).toBeGreaterThan(0);
          }

          /* The tokens sit in a cascade layer: a browser that dropped
           layered CSS would leave this custom property unset. */
          const surface = await page.evaluate(() =>
            getComputedStyle(document.documentElement)
              .getPropertyValue("--surface")
              .trim(),
          );

          expect(surface, "layered tokens applied").not.toBe("");

          const scrollWidth = await page.evaluate(
            () => document.documentElement.scrollWidth,
          );

          expect(scrollWidth, "no sideways scroll").toBeLessThanOrEqual(WIDTH);
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      },
      30_000,
    );

    /* Demo code sits closed behind ShowCode. The code island mounts
       its copy bar at load, so a disclosure opened later must already
       hold a usable copy button in every engine. */
    it(`${name}: an opened Show code disclosure holds its copy button`, async () => {
      if (!browser) throw new Error(`no ${name} (beforeAll failed)`);

      const context = await browser.newContext({
        viewport: { width: WIDTH, height: 844 },
      });

      try {
        const page = await context.newPage();

        await routeEcosystem(page);

        await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });

        const summary = page
          .locator("details.demo-show-code > summary")
          .first();

        await summary.focus();
        await page.keyboard.press("Enter");

        await expect
          .poll(() =>
            page
              .locator("details.demo-show-code")
              .first()
              .evaluate((d) => d.hasAttribute("open")),
          )
          .toBe(true);

        const copy = page
          .locator("details.demo-show-code[open] .code-island-bar .code-copy")
          .first();

        expect(await copy.isVisible()).toBe(true);
        expect(await copy.textContent()).toBe("COPY");
      } finally {
        await context.close();
      }
    }, 30_000);

    /* The color-mix tints sit behind @supports; a wrong query would
       drop every tint in every browser and still pass the floor suite,
       which only sees the plain grounds. Current engines have
       color-mix, so each tinted box must paint something other than
       its own plain ground, at rest and, where it tints on hover,
       under the pointer. */
    const TINTS: [selector: string, plain: string][] = [
      [".press-box-accent", "--surface"],
      [".press-box-shaded", "--hairline"],
      [".site-description", "--surface"],
      [".site-knob > summary", "--surface"],
    ];

    const HOVER_TINTS = [".press-box-accent", ".site-knob > summary"];

    it(`${name} paints the color-mix tints, at rest and on hover`, async () => {
      if (!browser) throw new Error(`no ${name} (beforeAll failed)`);

      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
      });

      try {
        const page = await context.newPage();
        await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });

        const grounds = await page.evaluate((tints) => {
          const resolve = (token: string): string => {
            const probe = document.createElement("span");
            probe.style.backgroundColor = `var(${token})`;
            document.body.append(probe);
            const value = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return value;
          };

          return tints.map(([s, token]) => {
            const el = document.querySelector(s);

            return {
              s,
              plain: resolve(token),
              ground: el ? getComputedStyle(el).backgroundColor : "missing",
            };
          });
        }, TINTS);

        for (const { s, plain, ground } of grounds) {
          expect(ground, s).not.toBe("missing");
          expect(ground, s).not.toBe(plain);

          /* A box that paints nothing also differs from its token; the
             tint must be a real, opaque ground. */
          expect(ground, `${s} paints no ground`).not.toMatch(
            /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/,
          );
        }

        for (const selector of HOVER_TINTS) {
          const rest = await page.$eval(
            selector,
            (el) => getComputedStyle(el).backgroundColor,
          );

          await page.hover(selector);

          /* .press-box eases its ground over 0.1s; wait it out. */
          await page.waitForFunction(
            ([sel, before]) => {
              const el = document.querySelector(sel);
              return el
                ? getComputedStyle(el).backgroundColor !== before
                : false;
            },
            [selector, rest] as const,
            { timeout: 2000 },
          );

          await page.mouse.move(0, 0);
        }
      } finally {
        await context.close();
      }
    }, 30_000);
  });

  /* The image loading state (mountImageLoading, and the lightbox's
     reuse of it) across engines. Holding the page's image requests
     open keeps every frame loading for as long as a check needs; the
     unit suite owns the grace-period timing, this owns what each
     engine paints. */
  describe.each(ENGINES)("%s image loading", (name, engine) => {
    let browser: Browser | undefined;

    beforeAll(async () => {
      browser = await engine.launch();
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
    });

    /* Built images live under /_astro/; nothing else is held. */
    async function holdImages(page: Page): Promise<() => Promise<void>> {
      const held: Route[] = [];
      let open = false;

      await page.route(
        "**/_astro/*.{webp,avif,png,jpg,jpeg,gif,svg}",
        (route) => {
          if (open) return route.continue();
          held.push(route);
        },
      );

      return async () => {
        open = true;
        await Promise.all(held.splice(0).map((r) => r.continue()));
      };
    }

    async function openHeld(
      reducedMotion: "reduce" | "no-preference" = "no-preference",
    ): Promise<{
      context: BrowserContext;
      page: Page;
      release: () => Promise<void>;
    }> {
      if (!browser) throw new Error(`no ${name} (beforeAll failed)`);

      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        reducedMotion,
      });

      const page = await context.newPage();

      await routeEcosystem(page);

      const release = await holdImages(page);
      await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
      return { context, page, release };
    }

    /* The first real (not the demo specimen's) frame still loading. */
    const TARGET = ".img-frame[data-loading]:not(.demo-img-loading)";

    /* Samples the target's three dots every 100ms across one 2s loop
       and reports, per dot, whether it was ever hidden. */
    async function dotsEverHidden(page: Page): Promise<boolean[]> {
      return page.evaluate(async (target) => {
        const frame = document.querySelector(target);

        const dots = [
          ...(frame?.querySelectorAll(".img-loading-dots i") ?? []),
        ];

        const hidden = dots.map(() => false);

        for (let t = 0; t < 21; t++) {
          dots.forEach((d, i) => {
            if (getComputedStyle(d).visibility === "hidden") hidden[i] = true;
          });

          await new Promise((resolve) => setTimeout(resolve, 100));
        }

        return hidden;
      }, TARGET);
    }

    it(`${name}: a held image shows the centered label, steps its dots, and clears on load`, async () => {
      const { context, page, release } = await openHeld();

      try {
        await page.waitForSelector(TARGET, { timeout: 5000 });

        await page.waitForFunction(
          (target) => {
            const label = document.querySelector(`${target} > .img-loading`);
            return label ? getComputedStyle(label).opacity === "1" : false;
          },
          TARGET,
          { timeout: 5000 },
        );

        const geometry = await page.$eval(TARGET, (frame) => {
          const label = frame.querySelector(".img-loading");
          const range = document.createRange();
          if (label) range.selectNodeContents(label);
          const f = frame.getBoundingClientRect();
          const t = range.getBoundingClientRect();

          return {
            dx: Math.abs(f.left + f.width / 2 - (t.left + t.width / 2)),
            dy: Math.abs(f.top + f.height / 2 - (t.top + t.height / 2)),
            text: label?.textContent ?? "",
            img: getComputedStyle(frame.querySelector("img") ?? frame).opacity,
          };
        });

        expect(geometry.text).toBe("$>Loading...");
        expect(geometry.dx, "label centered across").toBeLessThanOrEqual(2);
        expect(geometry.dy, "label centered down").toBeLessThanOrEqual(2);

        expect(Number(geometry.img), "image held transparent").toBeLessThan(
          0.01,
        );

        expect(await dotsEverHidden(page)).toEqual([true, true, true]);

        /* Tag the frame so it can be found once its mark clears. */
        await page.$eval(TARGET, (frame) => {
          frame.setAttribute("data-engine-target", "");
          frame.scrollIntoView();
        });

        await release();
        const target = "[data-engine-target]";

        await page.waitForFunction(
          (sel) => !document.querySelector(sel)?.hasAttribute("data-loading"),
          target,
          { timeout: 10_000 },
        );

        await page.waitForFunction(
          (sel) => {
            const img = document.querySelector(`${sel} > img`);
            return img ? getComputedStyle(img).opacity === "1" : false;
          },
          target,
          { timeout: 5000 },
        );

        await page.waitForFunction(
          (sel) => !document.querySelector(`${sel} > .img-loading`),
          target,
          { timeout: 2000 },
        );
      } finally {
        await context.close();
      }
    }, 30_000);

    it(`${name}: under reduced motion a held image's dots hold at three`, async () => {
      const { context, page } = await openHeld("reduce");

      try {
        await page.waitForSelector(TARGET, { timeout: 5000 });
        expect(await dotsEverHidden(page)).toEqual([false, false, false]);
      } finally {
        await context.close();
      }
    }, 30_000);

    it(`${name}: the lightbox viewbox shows the loading state while its image is held`, async () => {
      const { context, page, release } = await openHeld();

      try {
        await page.waitForSelector("a.lightbox-link[data-island-lightbox]", {
          timeout: 5000,
        });

        await page.locator("a.lightbox-link").first().click();

        await page.waitForSelector(".lb-viewbox[data-loading]", {
          timeout: 5000,
        });

        await release();

        await page.waitForFunction(
          () =>
            !document
              .querySelector(".lb-viewbox")
              ?.hasAttribute("data-loading"),
          undefined,
          { timeout: 10_000 },
        );
      } finally {
        await context.close();
      }
    }, 30_000);
  });

  /* browser.test.ts holds these flows in detail in Chrome; here each
     one runs once in every engine, for what engines do differently:
     focus, dialogs, resize, storage and smooth scrolling. */
  describe.each(ENGINES)("%s interactions", (name, engine) => {
    let browser: Browser | undefined;

    beforeAll(async () => {
      browser = await engine.launch();
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
    });

    interface Open {
      path?: string;
      width?: number;
      height?: number;
      /* Leaves the consent question unanswered, so its banner shows. */
      unanswered?: boolean;
      reducedMotion?: "reduce" | "no-preference";
    }

    async function drive(
      o: Open,
      act: (page: Page) => Promise<void>,
    ): Promise<void> {
      if (!browser) throw new Error(`no ${name} (beforeAll failed)`);

      const context = await browser.newContext({
        viewport: { width: o.width ?? 1440, height: o.height ?? 900 },
        colorScheme: "light",
        reducedMotion: o.reducedMotion ?? "reduce",
      });

      try {
        const page = await context.newPage();
        const errors: string[] = [];

        page.on("pageerror", (err) => errors.push(err.message));
        await routeEcosystem(page);

        if (!o.unanswered) {
          await page.addInitScript((key: string) => {
            if (localStorage.getItem(key) !== null) return;

            localStorage.setItem(
              key,
              JSON.stringify({ choice: "essential", version: 1, date: "x" }),
            );
          }, CONSENT_STORAGE_KEY);
        }

        await page.goto(`${ORIGIN}${o.path ?? "/"}`, {
          waitUntil: "networkidle",
        });

        await act(page);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }

    const focused = (page: Page, sel: string): Promise<boolean> =>
      page.evaluate(
        (s: string) => document.activeElement === document.querySelector(s),
        sel,
      );

    const focusIn = (page: Page, sel: string): Promise<boolean> =>
      page.evaluate(
        (s: string) =>
          document.querySelector(s)?.contains(document.activeElement) ?? false,
        sel,
      );

    /* Tabs to sel. Safari's Tab passes over links unless a setting says
       otherwise, so a link WebKit does not reach is focused directly. */
    async function tabTo(page: Page, sel: string, most: number): Promise<void> {
      for (let i = 0; i < most; i++) {
        await page.keyboard.press("Tab");
        if (await focused(page, sel)) return;
      }

      if (name === "webkit" && sel.endsWith("a")) {
        await page.locator(sel).first().focus();
      }

      expect(await focused(page, sel), `Tab reaches ${sel}`).toBe(true);
    }

    /* Opens from the keyboard, stays in the dialog through a round of
       Tabs, and closes on Escape back onto the opener. */
    async function keyboardModal(page: Page, opener: string): Promise<void> {
      const el = page.locator(opener).first();

      await el.scrollIntoViewIfNeeded();
      await el.focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector("dialog[open]");
      expect(await focusIn(page, "dialog[open]")).toBe(true);

      const strays: string[] = [];

      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");

        const stray = await page.evaluate(() => {
          const a = document.activeElement;

          /* The body, or the html element in Firefox, is the browser's
             own controls between two rounds. */
          if (!a || a === document.body || a === document.documentElement) {
            return "";
          }

          if (document.querySelector("dialog[open]")?.contains(a)) return "";
          return a.outerHTML.slice(0, 80);
        });

        if (stray) strays.push(stray);
      }

      expect(strays, "Tab left the modal").toEqual([]);

      await page.keyboard.press("Escape");
      await page.waitForSelector("dialog[open]", { state: "detached" });
      await expect.poll(() => focused(page, opener)).toBe(true);
    }

    it(`${name}: the lightbox holds focus and Escape hands it back`, async () => {
      await drive({}, (page) =>
        keyboardModal(page, "a.lightbox-link[data-lb-original]"),
      );
    }, 30_000);

    it(`${name}: the plate frame's modal holds focus and Escape puts the sample back`, async () => {
      await drive({}, async (page) => {
        const sample =
          "#components .plate-frame [data-plate-frame-content] img";

        expect(await page.locator(sample).count()).toBeGreaterThan(0);
        await keyboardModal(page, "#components .plate-frame-corner");
        expect(await page.locator(sample).count()).toBeGreaterThan(0);
        expect(await page.locator(".plate-frame.is-popped").count()).toBe(0);
      });
    }, 30_000);

    it(`${name}: a popout opens on its trigger, reaches its link, and Escape returns`, async () => {
      await drive({}, async (page) => {
        const trigger = page.locator("#demo-popout-2");

        await trigger.evaluate((t) => {
          t.scrollIntoView({ block: "center", behavior: "instant" });
        });

        await trigger.click();
        const box = page.locator("dialog.popout[open]");
        await box.waitFor();

        const gap = async (): Promise<number> => {
          const b = await box.boundingBox();
          const t = await trigger.boundingBox();
          if (!b || !t) throw new Error("no box");
          return b.y - (t.y + t.height);
        };

        const first = await gap();
        expect(first).toBeGreaterThan(0);

        await page.evaluate(() => {
          window.scrollBy({ top: 40, behavior: "instant" });
        });

        await expect
          .poll(async () => Math.abs((await gap()) - first))
          .toBeLessThanOrEqual(1);

        await page.keyboard.press("Escape");
        await expect.poll(() => box.count()).toBe(0);
        await expect.poll(() => focused(page, "#demo-popout-2")).toBe(true);

        await page.locator("#demo-popout-1").focus();
        await page.keyboard.press("Enter");
        await box.waitFor();

        /* The popout moves Tab through its own stops, so its link is
           reached in WebKit too, with no help. */
        const link = "dialog.popout .popout-body a";

        for (let i = 0; i < 2; i++) await page.keyboard.press("Tab");
        expect(await focused(page, link), "Tab reaches the link").toBe(true);

        /* Off the last stop the box closes and focus moves on past the
           trigger, not to the top of the page. */
        await page.keyboard.press("Tab");
        await expect.poll(() => box.count()).toBe(0);

        expect(
          await page.evaluate(() => {
            const t = document.getElementById("demo-popout-1");
            const a = document.activeElement;

            return (
              !!t &&
              !!a &&
              !!(
                t.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING
              )
            );
          }),
          "focus moves on past the trigger",
        ).toBe(true);

        await page.locator("#demo-popout-1").focus();
        await page.keyboard.press("Enter");
        await box.waitFor();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Escape");
        await expect.poll(() => box.count()).toBe(0);
        await expect.poll(() => focused(page, "#demo-popout-1")).toBe(true);
      });
    }, 30_000);

    it(`${name}: at phone width the popout is a sheet and its backdrop closes it`, async () => {
      await drive({ width: WIDTH, height: 844 }, async (page) => {
        await page.locator("#demo-popout-1").click();
        const box = page.locator("dialog.popout[open]");
        await box.waitFor();

        expect(
          await box.evaluate((s) => {
            const r = s.getBoundingClientRect();

            return {
              modal: s.matches(":modal"),
              bottomGap: Math.round(window.innerHeight - r.bottom),
              /* The body's width: the locked page keeps a classic
                 scrollbar's gutter, which the sheet stops at. */
              fullWidth:
                Math.round(r.width) ===
                Math.round(document.body.getBoundingClientRect().width),
              locked:
                document.documentElement.classList.contains("popout-open"),
            };
          }),
        ).toEqual({ modal: true, bottomGap: 0, fullWidth: true, locked: true });

        await page.mouse.click(20, 20);
        await expect.poll(() => box.count()).toBe(0);

        expect(
          await page.evaluate(() =>
            document.documentElement.classList.contains("popout-open"),
          ),
        ).toBe(false);
      });
    }, 30_000);

    it(`${name}: the mobile menu opens from the keyboard and Escape returns to its button`, async () => {
      await drive({ width: WIDTH, height: 844 }, async (page) => {
        await page.locator(".menu-toggle").focus();
        await page.keyboard.press("Enter");

        expect(
          await page.locator(".menu-toggle").getAttribute("aria-expanded"),
        ).toBe("true");

        await page.locator("#primary-menu.open").waitFor();
        await tabTo(page, "#primary-menu a", 1);
        await page.keyboard.press("Escape");
        expect(await page.locator("#primary-menu.open").count()).toBe(0);
        expect(await focused(page, ".menu-toggle")).toBe(true);
      });
    }, 30_000);

    it(`${name}: the search flyout opens into its field, closes on Escape, and submits`, async () => {
      await drive({}, async (page) => {
        const icon = ".navigation-search-icon";

        await page.locator(icon).focus();
        await page.keyboard.press("Enter");

        await expect
          .poll(() => focused(page, ".site-header .search-field"))
          .toBe(true);

        await page.keyboard.press("Escape");
        expect(await focused(page, icon)).toBe(true);

        await page.keyboard.press("Enter");

        await expect
          .poll(() => focused(page, ".site-header .search-field"))
          .toBe(true);

        await page.keyboard.type("keys");
        await page.keyboard.press("Enter");
        await page.waitForURL("**/search/?s=keys");
      });
    }, 30_000);

    it(`${name}: a toc link lands on its section and marks it`, async () => {
      await drive({}, async (page) => {
        for (const id of ["components", "getting-started"]) {
          await page
            .locator(`[data-toc] a[href="#${id}"]:visible`)
            .first()
            .click();

          await page.waitForURL(`**/#${id}`);

          await page.waitForFunction(
            (hash: string) =>
              document
                .querySelector('[data-toc] a[aria-current="true"]')
                ?.getAttribute("href") === hash,
            `#${id}`,
          );

          const top = await page
            .locator(`[id="${id}"]`)
            .evaluate((el) => el.getBoundingClientRect().top);

          expect(top).toBeGreaterThanOrEqual(-1);
          expect(top).toBeLessThanOrEqual(80);
        }
      });
    }, 30_000);

    it(`${name}: the theme toggle flips the page, stores it, and the next load keeps it`, async () => {
      await drive({}, async (page) => {
        const theme = () =>
          page.evaluate(
            () => document.documentElement.dataset.theme ?? "light",
          );

        const ground = () =>
          page.evaluate(() => getComputedStyle(document.body).backgroundColor);

        expect(await theme()).toBe("light");
        const before = await ground();

        await page.locator(".site-knob > summary").click();
        await page.locator(".site-knob .theme-toggle").click();
        expect(await theme()).toBe("dark");
        await expect.poll(ground).not.toBe(before);

        expect(
          await page.evaluate(
            (k: string) => localStorage.getItem(k),
            THEME_STORAGE_KEY,
          ),
        ).toBe("dark");

        await page.reload({ waitUntil: "networkidle" });
        expect(await theme()).toBe("dark");
      });
    }, 30_000);

    it(`${name}: the palette knob opens from the keyboard and Escape closes it onto itself`, async () => {
      await drive({}, async (page) => {
        const knob = ".site-knob > summary";

        await page.locator(knob).focus();
        await page.keyboard.press("Enter");
        await page.locator(".site-knob[open]").waitFor();
        await page.keyboard.press("Tab");
        expect(await focusIn(page, ".site-toolbar-body")).toBe(true);
        await page.keyboard.press("Escape");

        await expect
          .poll(() => page.locator(".site-knob[open]").count())
          .toBe(0);

        expect(await focused(page, knob)).toBe(true);
      });
    }, 30_000);

    /* Motion on: the banner's exit is an animation the script waits for. */
    it(`${name}: the consent banner answers from the keyboard and stays answered`, async () => {
      await drive(
        { unanswered: true, reducedMotion: "no-preference" },
        async (page) => {
          const banner = page.locator("[data-consent-banner]");

          await expect.poll(() => banner.isVisible()).toBe(true);
          const skip = 'a[href="#consent-banner"]';

          if (name === "webkit") await page.locator(skip).focus();
          else await tabTo(page, skip, 1);

          await page.keyboard.press("Enter");

          await expect.poll(() => focused(page, "#consent-banner")).toBe(true);

          await tabTo(page, 'button[data-consent="essential"]', 2);

          await page.keyboard.press("Enter");
          await page.keyboard.press("Escape");
          await expect.poll(() => banner.isVisible()).toBe(false);
          expect(await focused(page, "#primary-content")).toBe(true);

          expect(
            await page.evaluate(
              (k: string) =>
                (
                  JSON.parse(localStorage.getItem(k) ?? "{}") as {
                    choice?: string;
                  }
                ).choice,
              CONSENT_STORAGE_KEY,
            ),
          ).toBe("essential");

          await page.reload({ waitUntil: "networkidle" });
          expect(await banner.isVisible()).toBe(false);
        },
      );
    }, 30_000);

    it(`${name}: the cookie settings save a new choice`, async () => {
      await drive({ path: "/cookies/" }, async (page) => {
        await page
          .locator('[data-consent-settings] input[value="all"]')
          .check();

        await page
          .locator('[data-consent-settings] button[type="submit"]')
          .click();

        await expect
          .poll(() =>
            page.evaluate(() => document.documentElement.dataset.consentState),
          )
          .toBe("all");

        expect(
          (await page.locator("[data-consent-saved]").textContent())?.trim(),
        ).toBe("Your cookie settings were saved.");
      });
    }, 30_000);

    it(`${name}: the code toggle flips every code box and the choice survives a reload`, async () => {
      await drive({}, async (page) => {
        const grounds = () =>
          page.evaluate(() =>
            [...document.querySelectorAll("pre.astro-code")].map(
              (pre) => getComputedStyle(pre).backgroundColor,
            ),
          );

        const toggle = page.locator(".code-island-bar .code-theme").first();
        await toggle.scrollIntoViewIfNeeded();
        expect(new Set(await grounds())).toEqual(new Set(["rgb(27, 20, 12)"]));

        await toggle.click();

        expect(new Set(await grounds())).toEqual(
          new Set(["rgb(255, 255, 255)"]),
        );

        await page.reload({ waitUntil: "networkidle" });

        expect(new Set(await grounds())).toEqual(
          new Set(["rgb(255, 255, 255)"]),
        );

        expect(await toggle.getAttribute("aria-label")).toBe(
          "Switch code to dark",
        );
      });
    }, 30_000);

    /* A modal the window resizes ends at the size a fresh page opens it
       at: the measuring leans on ResizeObserver timing and on classic
       scrollbars, which the engines do not share. */
    const MODALS = {
      "a gallery plate": ".gallery-plates a.lightbox-link",
      "a plate frame": "#components .plate-frame-corner",
      "the path player": ".demo-path-player",
    };

    const sizes = (page: Page) =>
      page.locator(".pm-dialog[open]").evaluate((d) =>
        [".pm-plate", ".lb-viewbox", "[data-plate-frame-content]"].map(
          (sel) => {
            const r = d.querySelector(sel)?.getBoundingClientRect();
            return r ? [Math.round(r.width), Math.round(r.height)] : null;
          },
        ),
      );

    const settled = () => new Promise((r) => setTimeout(r, 400));

    async function openModal(page: Page, sel: string): Promise<void> {
      await page.locator(sel).first().click();
      await page.locator(".pm-dialog[open]").waitFor();
      await settled();
    }

    it.each(Object.entries(MODALS))(
      `${name}: %s fits a resized window like a fresh one`,
      async (_, sel) => {
        let want: unknown;

        await drive({ width: 1024, height: 768 }, async (page) => {
          await openModal(page, sel);
          want = await sizes(page);
        });

        await drive({ width: 2384, height: 1649 }, async (page) => {
          await openModal(page, sel);
          expect(await sizes(page)).not.toEqual(want);
          await page.setViewportSize({ width: 1024, height: 768 });

          /* WebKit on Linux can deliver the resize event a second or two
             late on a busy machine; the modal fits once it arrives. */
          await expect
            .poll(() => sizes(page), { timeout: 10_000 })
            .toEqual(want);

          expect(
            await page.evaluate(() => {
              const r = document
                .querySelector(".pm-dialog[open] .pm-plate")
                ?.getBoundingClientRect();

              return !!r && r.left >= 0 && r.right <= window.innerWidth;
            }),
          ).toBe(true);
        });
      },
      40_000,
    );
  });

  /* Chromium alone: Playwright's Firefox and WebKit run without the
     back/forward cache, and so does its headless shell, so this is the
     full browser with the flag that turns the cache off removed. */
  it("a page restored by Back takes up the theme and the consent answer given since", async () => {
    const browser = await chromium.launch({
      channel: "chromium",
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
    });

    try {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: "light",
      });

      const page = await context.newPage();

      await routeEcosystem(context);

      await page.goto(`${ORIGIN}/privacy/`, { waitUntil: "networkidle" });

      await page.evaluate(() => {
        window.addEventListener("pageshow", (e) => {
          document.documentElement.dataset.restored = String(e.persisted);
        });

        location.href = "/terms/";
      });

      await page.waitForURL("**/terms/");
      await page.waitForLoadState("networkidle");
      await page.locator('button[data-consent="essential"]').click();
      await page.locator(".theme-toggle:visible").first().click();
      await page.goBack({ waitUntil: "commit" });

      const state = () =>
        page.evaluate(() => ({
          path: location.pathname,
          restored: document.documentElement.dataset.restored,
          theme: document.documentElement.dataset.theme,
          banner: document.querySelector<HTMLElement>("[data-consent-banner]")
            ?.hidden,
        }));

      await expect.poll(state, { timeout: 5000 }).toEqual({
        path: "/privacy/",
        restored: "true",
        theme: "dark",
        banner: true,
      });
    } finally {
      await browser.close();
    }
  }, 30_000);
});

/* The floor kit's contrast checks flip the theme with setTheme and read
   colors straight after. Links ease their colors (--transition), so
   setTheme must resolve only once the fade it started is over, or axe
   reads a color between the two themes. A slow fade makes a mid-fade
   read certain; the CSS animation alongside never ends and must not
   hold it up. */
describe.skipIf(!enabled)("floor kit setTheme", () => {
  it.each(ENGINES)(
    "%s: resolves with the new theme's colors fully painted",
    async (_name, engine) => {
      const browser = await engine.launch();

      try {
        const page = await browser.newPage();

        await page.setContent(`
          <style>
            a { color: rgb(0, 0, 0); transition: color 0.6s linear; }
            [data-theme="dark"] a { color: rgb(255, 255, 255); }
            i { animation: spin 1s linear infinite; }
            @keyframes spin { to { transform: rotate(1turn); } }
          </style>
          <a href="#">link</a><i>dot</i>
        `);

        await setTheme(page, "dark");

        expect(await page.$eval("a", (a) => getComputedStyle(a).color)).toBe(
          "rgb(255, 255, 255)",
        );
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});
