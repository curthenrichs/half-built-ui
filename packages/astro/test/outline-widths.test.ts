/* One outline weight across the packages: focus rings are the literal
   2px (design record, Tokens and CSS), hover rings and other outlines
   ride var(--stroke), and nothing else. A 3px focus ring and a 1px hover
   ring both slipped in once. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOTS = ["../../css/src", "../src"].map((r) =>
  fileURLToPath(new URL(r, import.meta.url)),
);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
  );
}

describe("outline widths", () => {
  it("every outline is 2px, var(--stroke), none or 0", () => {
    const bad: string[] = [];

    for (const file of ROOTS.flatMap(walk).filter((f) =>
      /\.(css|astro)$/.test(f),
    )) {
      const text = readFileSync(file, "utf-8");

      for (const m of text.matchAll(/(?<![\w-])outline\s*:\s*([^;{}]+);/g)) {
        const value = m[1].trim();

        if (!/^(none|0|2px\b|var\(--stroke\))/.test(value)) {
          bad.push(`${file}: outline: ${value}`);
        }
      }
    }

    expect(bad).toEqual([]);
  });
});
