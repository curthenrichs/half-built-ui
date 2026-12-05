/* The demo in browsers at the support floor, on @half-built/tooling's
   floor kit (packages/tooling/src/test-kit/floor.mjs). The engine
   suite in site/test runs current builds; this runs the old ones.

   Serves site/dist (build the site first) from the kit's small server,
   so it needs only this folder's install; the kit is imported by path
   because this folder cannot resolve the workspace's packages. Run
   from site/floor:
     npm ci && npm run install-browsers && npm test */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { URL } from "node:url";
import { firefox, webkit } from "playwright";
import { chromium } from "playwright-chromium-99";
import { floorSuite } from "../../packages/tooling/src/test-kit/floor.mjs";

const require = createRequire(import.meta.url);

floorSuite({
  dist: new URL("../dist/", import.meta.url),
  engines: { chromium, firefox, webkit },
  axe: require.resolve("axe-core/axe.min.js"),
  pages: [
    "/",
    "/search/",
    "/privacy/",
    "/cookies/",
    "/accessibility/",
    "/terms/",
    "/2026/09/01/sample-published/",
    "/404.html",
  ],
  ecosystem: {
    fixture: await readFile(
      new URL("../test/fixtures/ecosystem.json", import.meta.url),
      "utf-8",
    ),
    text: "Sample Alpha",
  },
  /* The rules whose color-mix tints sit behind @supports over a plain
     ground (the fallback contrast test in packages/tooling names the
     same set), and the demo's own two. */
  fallbacks: [
    ".press-box-accent",
    ".press-box-shaded",
    ".toc-inline-summary",
    ".site-description",
    ".site-knob > summary",
    '.site-toolbar-presets button[aria-pressed="true"]',
  ],
  consentPath: "/",
  lightboxPath: "/",
  imageLoading: {
    path: "/",
    target: ".img-frame[data-loading]:not(.demo-img-loading)",
  },
});
