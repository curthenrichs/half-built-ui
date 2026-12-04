// @vitest-environment jsdom
/* What the fixture page's props do in built HTML: every marked string
   reaches the page, and the rest have the effect they are for. It runs
   with the browser suites (BROWSER_TESTS=1) because it builds. */
import { beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { FIXTURE, usage } from "./component-usage";

const enabled = process.env.BROWSER_TESTS === "1";
const ROOT = join(import.meta.dirname, "../..");
const ASTRO = join(ROOT, "node_modules/astro/astro.js");

const PAGE = join(ROOT, "node_modules/.cache/component-props/dist/index.html");

describe.skipIf(!enabled)("component props, built", () => {
  let html = "";
  let doc: Document;

  beforeAll(async () => {
    await promisify(execFile)(process.execPath, [
      ASTRO,
      "build",
      "--root",
      FIXTURE,
    ]);

    html = readFileSync(PAGE, "utf-8");
    doc = new DOMParser().parseFromString(html, "text/html");
  }, 90_000);

  it("every marked string and class reaches the page", async () => {
    const missing: string[] = [];
    let checked = 0;

    for (const [component, props] of await usage([join(FIXTURE, "src")])) {
      for (const [prop, given] of props) {
        for (const value of given) {
          for (const [marker] of value.matchAll(
            /^zz-class-[\w-]+|zz [\w ]+|\/?zz-[\w-]+[./]?\w*\/?/g,
          )) {
            checked += 1;

            const there = marker.startsWith("zz-class-")
              ? doc.querySelector(`.${marker}`) !== null
              : html.includes(marker);

            if (!there) missing.push(`${component} ${prop}: ${marker}`);
          }
        }
      }
    }

    expect(checked).toBeGreaterThan(70);
    expect(missing).toEqual([]);
  });

  it("Shell takes the language and the consent version", () => {
    expect(doc.documentElement.lang).toBe("fr");
    expect(html).toMatch(/consentVersion = 7\b/);

    for (const sel of ["[data-consent-banner]", "[data-consent-settings]"]) {
      expect(doc.querySelector(sel)?.getAttribute("data-version")).toBe("7");
    }
  });

  it("the header's home page has the site name as its h1", () => {
    expect(doc.querySelector("h1.site-title")?.textContent.trim()).toBe(
      "Sample",
    );

    expect(
      doc.querySelector<HTMLInputElement>(".site-header .search-field")?.name,
    ).toBe("zz-search-param");
  });

  it("showDrafts links a draft and renders what waits for it", () => {
    expect(doc.querySelector("#draft-link a")?.getAttribute("href")).toBe(
      "/2026/01/01/draft/",
    );

    expect(html).toContain("zz WhenPublished");
  });

  it("badges sit on a gallery image and beside text", () => {
    for (const sel of [".zz-class-GalleryImage", ".zz-class-MediaText"]) {
      expect(doc.querySelector(sel)?.textContent, sel).toContain("AI Art");
    }
  });

  it("the house image replaces the YouTube spot's glyph", () => {
    const spot = doc.querySelector(".zz-class-YouTubeEmbed");
    expect(spot?.querySelector("img.yt-house-art")).not.toBeNull();
    expect(spot?.querySelector(".yt-house-glyph")).toBeNull();
  });

  it("a lightbox link given an href carries its own size and original", () => {
    const link = doc.querySelector(".zz-class-LightboxLink");
    expect(link?.getAttribute("data-lb-w")).toBe("321");
    expect(link?.getAttribute("data-lb-h")).toBe("123");
  });

  it("SmartImage loads as told", () => {
    const eager = doc.querySelector("img.zz-class-SmartImage");
    expect(eager?.hasAttribute("loading")).toBe(false);
    expect(eager?.getAttribute("fetchpriority")).toBe("high");

    expect(
      doc
        .querySelector('img[alt="zz SmartImage lazy"]')
        ?.getAttribute("loading"),
    ).toBe("lazy");
  });

  it("each listed field type, button type and variant renders as itself", () => {
    for (const type of ["text", "search", "url", "tel", "password"]) {
      expect(
        doc.querySelector(`.field-input[type="${type}"]`),
        type,
      ).not.toBeNull();
    }

    expect(
      [...doc.querySelectorAll("button")].find(
        (b) => b.textContent.trim() === "zz Button",
      )?.type,
    ).toBe("submit");

    expect(doc.querySelector(".subscribe-sidebar")).not.toBeNull();
    expect(doc.querySelector(".subscribe-post")).not.toBeNull();
    expect(doc.querySelector(".blog-image-frameless")).not.toBeNull();
    expect(doc.querySelectorAll(".zz-class-Step img")).toHaveLength(2);
    expect(doc.querySelectorAll("main")).toHaveLength(1);
  });
});
