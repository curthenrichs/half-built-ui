/* Reflow, text spacing and resized text (WCAG 2.2 1.4.10, 1.4.12 and
   1.4.4), for a consumer's Puppeteer suites: the conditions to load a
   page under, and a measure of what crosses the window's sides or gets
   cut. axe checks none of these. Moved from the half-built-ui demo's
   suite so the demo and its consumers hold their pages to one copy. */
import type { Page } from "puppeteer-core";
import { stopMotion } from "./browser-server.ts";

export interface ReflowCondition {
  label: string;
  width: number;
  height: number;
  /* A style added after load; empty for none. */
  css: string;
}

export const REFLOW_CONDITIONS: ReflowCondition[] = [
  /* 1.4.10: a 320px window is a 1280px one at 400% zoom. */
  { label: "a 320px window", width: 320, height: 640, css: "" },
  {
    label: "text spacing (WCAG 1.4.12)",
    width: 390,
    height: 844,
    css: "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }",
  },
  {
    label: "200% text (WCAG 1.4.4)",
    width: 390,
    height: 844,
    css: "html { font-size: 200% !important; }",
  },
];

/* Sizes the page to the condition as a touch screen, loads url, stops
   motion so nothing is read mid-flight, then adds the condition's
   style. Set up storage or routes on the page before calling. */
export async function reflowPage(
  page: Page,
  url: string,
  condition: ReflowCondition,
): Promise<Page> {
  await page.setViewport({
    width: condition.width,
    height: condition.height,
    hasTouch: true,
  });

  await page.goto(url, { waitUntil: "networkidle0" });
  await stopMotion(page);
  if (condition.css) await page.addStyleTag({ content: condition.css });

  return page;
}

export interface Sideways {
  /* How far the page scrolls sideways past the window; 0 or less is none. */
  page: number;
  /* Elements crossing the window's sides outside a scrolling box. */
  out: string[];
  /* Text cut off inside its own box (overflow-x hidden). */
  cut: string[];
}

/* Whatever crosses the window's sides outside a scrolling box, and text
   cut off inside its own. An open modal dialog is measured alone. A
   page passes with page <= 0 and both lists empty. */
export function sideways(page: Page): Promise<Sideways> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const modal = document.querySelector("dialog:modal");

    const boxed = (el: Element): boolean => {
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== "visible") return true;
      }

      return false;
    };

    const out = [...(modal ?? document.body).querySelectorAll("*")]
      .filter((el) => {
        const r = el.getBoundingClientRect();

        return (
          r.width > 0 &&
          (r.right > width + 1 || r.left < -1) &&
          getComputedStyle(el).visibility !== "hidden" &&
          !el.closest(".screen-reader-text, .skip-link") &&
          !boxed(el)
        );
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);

    const cut = [...(modal ?? document.body).querySelectorAll("*")]
      .filter((el) => {
        const s = getComputedStyle(el);

        return (
          el.clientWidth > 0 &&
          s.overflowX === "hidden" &&
          s.visibility !== "hidden" &&
          el.scrollWidth > el.clientWidth + 1 &&
          [...el.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
          ) &&
          !el.closest(".screen-reader-text, .skip-link")
        );
      })
      .map((el) => `${el.className}: ${el.textContent.trim()}`);

    return {
      page: document.documentElement.scrollWidth - width,
      out,
      cut,
    };
  });
}
