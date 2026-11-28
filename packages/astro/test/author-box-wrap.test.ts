/* A long unbroken author name or bio must wrap inside the box at the
   browser floor. WebKit 15.4 sometimes lays the name out unbroken
   under overflow-wrap: anywhere when the page reflows during load (the
   consent banner appearing was enough), and its scroll width then
   stays wide: the floor job caught a sideways scroll on the demo's
   long-name author box. word-break: break-word (deprecated, and the
   same as overflow-wrap: anywhere in current engines) is the one that
   engine honors every time. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const SRC = readFileSync(
  new URL("../src/components/AuthorBox.astro", import.meta.url),
  "utf-8",
);

describe("AuthorBox wrapping", () => {
  it("the name and bio carry overflow-wrap: anywhere and the word-break fallback", () => {
    expect(SRC).toMatch(
      /\.author-box-name,\s*\.author-box-bio \{[^}]*overflow-wrap: anywhere;[^}]*word-break: break-word;/,
    );
  });
});
