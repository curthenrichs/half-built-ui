/* A site in browsers at the support floor (browser-floor.json): the
   checks that a built site's pages, its color-mix fallbacks, the
   consent banner, the lightbox and the image loading state hold in the
   floor engines themselves. Old Playwright releases bundle them
   (Chromium 99 from 1.18, Firefox 98 and WebKit 15.4 from 1.21), and
   none has color-mix, so every fallback ground is what they paint.

   The floor runs from its own small install that holds those old
   releases, so this module imports nothing but Node: the consumer's
   floor script passes in the engines and axe-core from that install,
   and imports this file by path (it may not be able to resolve
   @half-built/tooling at all). Plain .mjs, types in floor.d.mts.

     import { floorSuite } from "<path to>/@half-built/tooling/src/test-kit/floor.mjs";
     floorSuite({ dist, engines, axe, pages, ... });

   Run it with `node --test`. */
/* Node's URL, and the page globals the evaluate() callbacks run with
   in the browser: */
/* global URL, document, window, getComputedStyle, requestAnimationFrame, setTimeout, CSS, CSSTransition */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

/* The floor versions, read beside this file so the kit and the floor
   it checks always come from the same tooling release. */
export const FLOOR = JSON.parse(
  await readFile(new URL("../browser-floor.json", import.meta.url), "utf-8"),
);

/* The viewport every page opens in unless a test asks for a width. */
const PHONE = { width: 390, height: 844 };

export const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

/* A static server over dist on a free loopback port: a directory serves
   its index.html, and a missing path serves 404.html with a 404, as
   Cloudflare Pages does. */
export async function serveDist(dist) {
  const root = dist instanceof URL ? fileURLToPath(dist) : dist;

  const server = createServer(async (req, res) => {
    const path = normalize(
      decodeURIComponent(new URL(req.url, "http://x").pathname),
    );

    let file = join(root, path);

    try {
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      const body = await readFile(file);

      res.writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      });

      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": TYPES[".html"] });
      res.end(await readFile(join(root, "404.html")));
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/* A hovered box eases its colors in (.press-box over 0.1s), so a read
   straight after hover() can land mid-transition. Resolves once the
   element is hovered and two frames in a row paint the same colors. */
async function settledColors(el) {
  await el.evaluate(
    (e) =>
      new Promise((resolve) => {
        let last = "";

        const tick = () => {
          const cs = getComputedStyle(e);
          const now = `${cs.color}|${cs.backgroundColor}|${cs.borderTopColor}`;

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
}

/* Flips the root's data-theme and resolves once the color transitions
   the flip started have finished (--transition eases colors over
   0.1s), so a contrast read never lands mid-fade. Reading the running
   animations flushes style, which is what starts the transitions; CSS
   animations (loading dots) loop forever and are left out. */
export async function setTheme(page, theme) {
  await page.evaluate(async (t) => {
    document.documentElement.dataset.theme = t;

    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished.catch(() => {})),
    );

    await new Promise((resolve) => requestAnimationFrame(resolve));
  }, theme);
}

/* Samples one frame's three dots every 100ms across one 2s loop and
   reports, per dot, whether it was ever hidden. */
async function dotsEverHidden(page, frame) {
  return page.evaluate(async (sel) => {
    const dots = [
      ...(document
        .querySelector(sel)
        ?.querySelectorAll(".img-loading-dots i") ?? []),
    ];

    const hidden = dots.map(() => false);

    for (let t = 0; t < 21; t++) {
      dots.forEach((d, i) => {
        if (getComputedStyle(d).visibility === "hidden") hidden[i] = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    return hidden;
  }, frame);
}

export function floorSuite({
  dist,
  engines,
  axe,
  pages,
  ecosystem,
  fallbacks = [],
  fallbackPages = ["/"],
  consentPath,
  lightboxPath,
  imageLoading,
}) {
  /* Each engine against its floor entry: a release bump that changes a
     bundled engine fails here, not silently. */
  const ENGINES = [
    ["chromium", engines.chromium, FLOOR.chrome],
    ["firefox", engines.firefox, FLOOR.firefox],
    ["webkit", engines.webkit, FLOOR.safari],
  ];

  let server;
  let origin;

  async function openPage(browser, path, options = {}) {
    const context = await browser.newContext({
      viewport: { width: options.width ?? PHONE.width, height: PHONE.height },
      reducedMotion: options.reducedMotion ?? "no-preference",
    });

    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    /* The footer's ecosystem island fetches a live endpoint; the
       fixture keeps the run offline and deterministic. */
    if (ecosystem) {
      await page.route("**/ecosystem.json", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: ecosystem.fixture,
        }),
      );
    }

    let release = async () => {};

    if (options.holdImages) {
      const held = [];
      let open = false;

      await page.route(
        "**/_astro/*.{webp,avif,png,jpg,jpeg,gif,svg}",
        (route) => {
          if (open) return route.continue();
          held.push(route);
        },
      );

      release = async () => {
        open = true;
        await Promise.all(held.splice(0).map((r) => r.continue()));
      };
    }

    await page.goto(`${origin}${path}`, {
      waitUntil: options.holdImages ? "domcontentloaded" : "networkidle",
      timeout: 20_000,
    });

    return { context, page, errors, release };
  }

  /* axe's contrast rule over the fallback boxes that are rendered. */
  async function contrastViolations(page) {
    await page.addScriptTag({ path: axe });

    return page.evaluate(async (selectors) => {
      const include = selectors
        .flatMap((s) => [...document.querySelectorAll(s)])
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => [el]);

      if (include.length === 0) return ["no fallback box rendered"];

      const result = await window.axe.run(
        { include },
        { runOnly: ["color-contrast"] },
      );

      return result.violations.flatMap((v) =>
        v.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary}`),
      );
    }, fallbacks);
  }

  before(async () => {
    server = await serveDist(dist);
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    server?.close();
  });

  for (const [name, engine, floor] of ENGINES) {
    describe(`${name} at the floor`, () => {
      let browser;

      before(async () => {
        browser = await engine.launch();
      });

      after(async () => {
        await browser?.close();
      });

      test(`${name} is version ${floor} and has no color-mix`, async () => {
        const major = browser
          .version()
          .split(".")
          .slice(0, floor.includes(".") ? 2 : 1)
          .join(".");

        assert.equal(major, floor);

        const { context, page } = await openPage(browser, "/");

        try {
          const colorMix = await page.evaluate(() =>
            CSS.supports("background", "color-mix(in srgb, red, blue)"),
          );

          assert.equal(
            colorMix,
            false,
            "fallbacks are what this engine paints",
          );
        } finally {
          await context.close();
        }
      });

      for (const path of pages) {
        test(`${name} renders ${path}`, async () => {
          const { context, page, errors } = await openPage(browser, path);

          try {
            for (const selector of ["header", "main", "footer"]) {
              const box = await page.locator(selector).first().boundingBox();

              assert.ok(
                box && box.width > 0 && box.height > 0,
                `${selector} has a box`,
              );
            }

            const surface = await page.evaluate(() =>
              getComputedStyle(document.documentElement)
                .getPropertyValue("--surface")
                .trim(),
            );

            assert.notEqual(surface, "", "layered tokens applied");

            /* Against clientWidth, not the viewport: an engine with
               classic scrollbars would hide overflow up to its width. */
            const overflow = await page.evaluate(
              () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
            );

            assert.ok(overflow <= 0, `no sideways scroll (${overflow}px over)`);

            /* The island replaced the footer's baseline with the
               fixture, so the page's scripts ran. */
            if (ecosystem) {
              await page.waitForFunction(
                (text) =>
                  document
                    .querySelector("footer [data-ecosystem]")
                    ?.textContent.includes(text) ?? false,
                ecosystem.text,
                { timeout: 5000 },
              );
            }

            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        });
      }

      /* A fresh context has no stored answer, so the consent banner
         asks: sticky at the viewport bottom, then gone after a choice
         and a close. Sticky, ResizeObserver and scroll-padding all
         predate the floor; this proves it. */
      if (consentPath) {
        test(`${name} shows the consent banner docked, and closes it after a choice`, async () => {
          const { context, page, errors } = await openPage(
            browser,
            consentPath,
          );

          try {
            const banner = page.locator("[data-consent-banner]");
            const box = await banner.boundingBox();

            assert.ok(box && box.height > 0, "the banner shows");

            assert.ok(
              Math.abs(box.y + box.height - PHONE.height) <= 1,
              `docked to the viewport bottom (${box.y + box.height})`,
            );

            const lift = await page.evaluate(() =>
              getComputedStyle(document.documentElement)
                .getPropertyValue("--consent-h")
                .trim(),
            );

            /* The script measures with offsetHeight, a whole number, and
               the box's height can be fractional, so the two can differ
               by a pixel either way (Chromium 99 gave 166px for a
               166.5px box). */
            assert.ok(
              /^\d+px$/.test(lift) &&
                Math.abs(parseFloat(lift) - box.height) <= 1,
              `--consent-h ${lift} carries the banner's height ${box.height}`,
            );

            await page.click('button[data-consent="essential"]');
            await page.keyboard.press("Escape");

            await page.waitForFunction(
              () =>
                document.querySelector("[data-consent-banner]")?.hidden ===
                true,
            );

            assert.equal(
              await page.evaluate(
                () => document.documentElement.dataset.consentState,
              ),
              "essential",
            );

            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        });
      }

      for (const path of fallbacks.length > 0 ? fallbackPages : []) {
        for (const width of [390, 1280]) {
          test(`${name} fallback boxes on ${path} hold AA contrast at ${width}px, both themes, rest and hover`, async () => {
            const { context, page } = await openPage(browser, path, {
              width,
            });

            try {
              for (const theme of ["light", "dark"]) {
                await setTheme(page, theme);

                const grounds = await page.evaluate(
                  (selectors) =>
                    selectors.flatMap((s) =>
                      [...document.querySelectorAll(s)]
                        .filter((el) => el.getClientRects().length > 0)
                        .map((el) => [s, getComputedStyle(el).backgroundColor]),
                    ),
                  fallbacks,
                );

                for (const [selector, ground] of grounds) {
                  assert.notEqual(
                    ground,
                    "rgba(0, 0, 0, 0)",
                    `${theme} ${selector} paints a ground`,
                  );
                }

                assert.deepEqual(
                  await contrastViolations(page),
                  [],
                  `${theme} at rest`,
                );

                for (const selector of fallbacks) {
                  const el = page.locator(selector).first();
                  if (!(await el.isVisible())) continue;
                  await el.hover();
                  await settledColors(el);

                  /* axe resolves a transparent box against the surface
                     behind it and passes, so the ground is checked too. */
                  assert.notEqual(
                    await el.evaluate(
                      (e) => getComputedStyle(e).backgroundColor,
                    ),
                    "rgba(0, 0, 0, 0)",
                    `${theme} hovering ${selector} paints a ground`,
                  );

                  assert.deepEqual(
                    await contrastViolations(page),
                    [],
                    `${theme} hovering ${selector}`,
                  );
                }

                await page.mouse.move(0, 0);
              }
            } finally {
              await context.close();
            }
          });
        }
      }

      if (lightboxPath) {
        test(`${name} opens and closes the lightbox on an image`, async () => {
          const { context, page, errors } = await openPage(
            browser,
            lightboxPath,
          );

          try {
            await page.locator("main a.lightbox-link").first().click();

            await page.waitForSelector("dialog.lb-dialog[open]", {
              timeout: 5000,
            });

            const shown = await page.$eval(
              "dialog.lb-dialog .lb-img",
              (img) => img.getAttribute("src") ?? "",
            );

            assert.notEqual(shown, "", "the lightbox shows an image");
            await page.keyboard.press("Escape");

            await page.waitForSelector("dialog.lb-dialog:not([open])", {
              state: "attached",
              timeout: 5000,
            });

            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        });
      }

      if (imageLoading) {
        const { path, target } = imageLoading;

        test(`${name} shows the image loading state: isolated frame, centered label, stepping dots, cleared on load`, async () => {
          const { context, page, release } = await openPage(browser, path, {
            width: 1280,
            holdImages: true,
          });

          try {
            await page.waitForSelector(target, { timeout: 5000 });

            await page.waitForFunction(
              (sel) => {
                const label = document.querySelector(`${sel} > .img-loading`);
                return label ? getComputedStyle(label).opacity === "1" : false;
              },
              target,
              { timeout: 5000 },
            );

            const m = await page.$eval(target, (frame) => {
              const label = frame.querySelector(".img-loading");
              const range = document.createRange();
              range.selectNodeContents(label);
              const f = frame.getBoundingClientRect();
              const t = range.getBoundingClientRect();

              return {
                isolation: getComputedStyle(frame).isolation,
                dx: Math.abs(f.left + f.width / 2 - (t.left + t.width / 2)),
                dy: Math.abs(f.top + f.height / 2 - (t.top + t.height / 2)),
              };
            });

            assert.equal(m.isolation, "isolate");

            assert.ok(
              m.dx <= 2 && m.dy <= 2,
              `label centered (off by ${m.dx}, ${m.dy})`,
            );

            assert.deepEqual(await dotsEverHidden(page, target), [
              true,
              true,
              true,
            ]);

            /* Tag the frame so it can be found once its mark clears,
               then let the images through: the mark, the label, and the
               image's hold all go. */
            await page.$eval(target, (frame) => {
              frame.setAttribute("data-floor-target", "");
              frame.scrollIntoView();
            });

            await release();

            await page.waitForFunction(
              () => {
                const frame = document.querySelector("[data-floor-target]");
                const img = frame?.querySelector("img");

                return (
                  frame !== null &&
                  !frame.hasAttribute("data-loading") &&
                  !frame.querySelector(".img-loading") &&
                  img !== null &&
                  img !== undefined &&
                  getComputedStyle(img).opacity === "1"
                );
              },
              undefined,
              { timeout: 15_000 },
            );
          } finally {
            await context.close();
          }
        });

        test(`${name} holds the loading dots at three under reduced motion`, async () => {
          const { context, page } = await openPage(browser, path, {
            width: 1280,
            holdImages: true,
            reducedMotion: "reduce",
          });

          try {
            await page.waitForSelector(target, { timeout: 5000 });

            assert.deepEqual(await dotsEverHidden(page, target), [
              false,
              false,
              false,
            ]);
          } finally {
            await context.close();
          }
        });
      }
    });
  }
}
