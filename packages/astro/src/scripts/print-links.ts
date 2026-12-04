/* Link addresses for print (owner rules 2026-12-03): a link to another
   site prints its address after its text, since paper cannot be clicked.
   print.css prints the full href by itself; this island trims it to the
   domain and path (data-print-href) and marks the links that print none
   (data-print-skip): same-site links written absolute, a link whose text
   already is its address, and links in the header and footer. Relative,
   in-page and non-web links need nothing. Nothing here changes the
   screen. */

import { claim, release, type Island, type IslandHandle } from "./core/island";
import { docOf } from "./core/dom";

export interface PrintLinksOptions {
  selector?: string;
  /* Links inside these print no address. */
  skipWithin?: string;
}

/* The domain without "www." and the path without its trailing slash; the
   query and fragment are left off. */
export function printAddress(url: URL): string {
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  return `${host}${path}`;
}

const bare = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");

export const mountPrintLinks: Island<PrintLinksOptions> = (
  root,
  options = {},
): IslandHandle => {
  const doc = docOf(root);

  const {
    selector = 'a[href^="http"]',
    skipWithin = ".site-header, .site-footer",
  } = options;

  const origin = doc.defaultView?.location.origin;
  const marked: HTMLAnchorElement[] = [];

  for (const a of root.querySelectorAll<HTMLAnchorElement>(selector)) {
    let url: URL;

    try {
      url = new URL(a.href);
    } catch {
      continue;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    if (!claim(a, "print-links")) continue;
    marked.push(a);

    const address = printAddress(url);

    if (
      url.origin === origin ||
      a.closest(skipWithin) !== null ||
      bare(a.textContent) === bare(address)
    ) {
      a.setAttribute("data-print-skip", "");
    } else {
      a.setAttribute("data-print-href", address);
    }
  }

  return {
    destroy(): void {
      for (const a of marked) {
        a.removeAttribute("data-print-href");
        a.removeAttribute("data-print-skip");
        release(a, "print-links");
      }
    },
  };
};
