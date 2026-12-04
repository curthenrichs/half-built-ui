// @vitest-environment jsdom
/* The print-links island: a link to another site gets its trimmed
   address for print.css to print after it; same-site links, links whose
   text is their address, and links in the header and footer are marked
   to print none. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountPrintLinks, printAddress } from "../src/scripts/print-links";

const ORIGIN = window.location.origin;

const PAGE = `
  <header class="site-header"><a id="social" href="https://social.example/me">Me</a></header>
  <main>
    <a id="out" href="https://www.cloudflare.com/web-analytics/">Cloudflare Web Analytics</a>
    <a id="root" href="https://cloudflare.com/">Cloudflare</a>
    <a id="query" href="https://example.com/a/b?x=1#top">Example</a>
    <a id="self" href="https://ui.half-built-robots.com">ui.half-built-robots.com</a>
    <a id="same-abs" href="${ORIGIN}/privacy/">Privacy</a>
    <a id="same-rel" href="/privacy/">Privacy</a>
    <a id="hash" href="#top">Top</a>
    <a id="mail" href="mailto:someone@example.com">Mail</a>
  </main>
  <footer class="site-footer"><a id="foot" href="https://github.com/x">GitHub</a></footer>`;

let handle: { destroy(): void } | undefined;

beforeEach(() => {
  document.body.innerHTML = PAGE;
});

afterEach(() => {
  handle?.destroy();
  handle = undefined;
});

const attrs = (id: string) => {
  const a = document.getElementById(id);
  return {
    href: a?.getAttribute("data-print-href") ?? null,
    skip: a?.hasAttribute("data-print-skip") ?? false,
  };
};

describe("printAddress", () => {
  it.each([
    [
      "https://www.cloudflare.com/web-analytics/",
      "cloudflare.com/web-analytics",
    ],
    ["https://cloudflare.com/", "cloudflare.com"],
    ["https://example.com/a/b?x=1#top", "example.com/a/b"],
    ["http://sub.example.org/x", "sub.example.org/x"],
  ])("%s prints as %s", (href, want) => {
    expect(printAddress(new URL(href))).toBe(want);
  });
});

describe("mountPrintLinks", () => {
  it("gives a link to another site its trimmed address", () => {
    handle = mountPrintLinks(document);

    expect(attrs("out")).toEqual({
      href: "cloudflare.com/web-analytics",
      skip: false,
    });

    expect(attrs("root")).toEqual({ href: "cloudflare.com", skip: false });
    expect(attrs("query")).toEqual({ href: "example.com/a/b", skip: false });
  });

  it("marks a link whose text already is its address to print none", () => {
    handle = mountPrintLinks(document);
    expect(attrs("self")).toEqual({ href: null, skip: true });
  });

  it("marks same-site links, header and footer links to print none", () => {
    handle = mountPrintLinks(document);
    expect(attrs("same-abs").skip).toBe(true);
    expect(attrs("social").skip).toBe(true);
    expect(attrs("foot").skip).toBe(true);
  });

  it("leaves relative, in-page and non-web links alone", () => {
    handle = mountPrintLinks(document);

    for (const id of ["same-rel", "hash", "mail"]) {
      expect(attrs(id), id).toEqual({ href: null, skip: false });
    }
  });

  it("is a no-op the second time, and destroy takes the marks off", () => {
    handle = mountPrintLinks(document);
    const again = mountPrintLinks(document);
    again.destroy();
    expect(attrs("out").href).toBe("cloudflare.com/web-analytics");

    handle.destroy();
    handle = undefined;
    expect(attrs("out")).toEqual({ href: null, skip: false });
    expect(attrs("self")).toEqual({ href: null, skip: false });
  });
});
