/* A long unbroken word (an author handle, a URL, a big number) must wrap
   inside its box at the browser floor. The floor's WebKit 15.4 drops
   overflow-wrap: anywhere: it never broke the post card's long author
   handle (576px in a 310px card) and only sometimes the author box's,
   and the page then scrolls sideways. .wrap-anywhere in patterns.css
   carries the wrap and the word-break fallback that engine honors;
   every box that wraps a long word wears it rather than its own copy
   (owner, 2026-11-30). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf-8");

describe(".wrap-anywhere", () => {
  it("patterns.css holds overflow-wrap: anywhere and the word-break fallback", () => {
    expect(read("../../css/src/patterns.css")).toMatch(
      /\.wrap-anywhere \{[^}]*overflow-wrap: anywhere;[^}]*word-break: break-word;/,
    );
  });

  it.each([
    ["AuthorBox name", "../src/components/AuthorBox.astro", "author-box-name"],
    ["AuthorBox bio", "../src/components/AuthorBox.astro", "author-box-bio"],
    ["PostCard author", "../src/components/PostCard.astro", "post-author"],
    [
      "StatLedger value",
      "../src/components/StatLedger.astro",
      "stat-ledger-value",
    ],
  ])("%s wears it", (_name, file, cls) => {
    expect(read(file)).toContain(`"${cls} wrap-anywhere"`);
  });

  it("the link tip wears it", () => {
    expect(read("../src/scripts/link-tip.ts")).toContain(
      'tip.className = "link-tip wrap-anywhere";',
    );
  });
});
