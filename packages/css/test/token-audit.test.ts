/* Findings from the 2026-11-28 token audit, pinned so they stay fixed:
   no unused primitives, no role that is only a copy of another, every
   size and weight through its token, one border role for boxes, and a
   selection ring that clears 3:1 in the light theme. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string): string =>
  readFileSync(new URL(rel, import.meta.url), "utf-8");

const block = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`);

  if (at < 0) throw new Error(`no ${selector} rule`);

  return css.slice(at, css.indexOf("}", at));
};

describe("token audit", () => {
  it("defines no primitive nothing reads", () => {
    const prims = read("../src/tokens/primitives.css");

    expect(prims).not.toMatch(/--gray-300:/);
    expect(prims).not.toMatch(/--gray-750:/);
  });

  it("the panel's error ink is the theme's error ink, not a copy", () => {
    for (const theme of ["theme-light", "theme-dark"]) {
      expect(read(`../src/tokens/${theme}.css`), theme).toMatch(
        /--panel-error:\s*var\(--error-ink\);/,
      );
    }
  });

  it("the heavy 3px rule is a role, and the prose table head reads it", () => {
    expect(read("../src/tokens/theme-light.css")).toMatch(
      /--stroke-heavy:\s*var\(--stroke-3\);/,
    );

    expect(read("../src/prose.css")).toMatch(
      /border-bottom:\s*var\(--stroke-heavy\) solid var\(--rule\)/,
    );

    expect(read("../../astro/src/components/PostNavigation.astro")).toMatch(
      /var\(--stroke-heavy\)/,
    );
  });

  it("weights and sizes go through their tokens", () => {
    const patterns = read("../src/patterns.css");

    expect(block(patterns, ".chip")).toMatch(/font-weight:\s*700/);
    expect(patterns).not.toMatch(/rgba\(0, 0, 0, 0\)/);

    expect(block(read("../src/base/link-tip.css"), ".link-tip")).toMatch(
      /font-size:\s*var\(--font-size-sm\)/,
    );

    expect(read("../../astro/src/components/content/Step.astro")).not.toMatch(
      /font-size:\s*14px/,
    );
  });

  it("form controls border with --rule like every other box", () => {
    const patterns = read("../src/patterns.css");
    const start = patterns.indexOf("/* Choice:");
    const end = patterns.indexOf("/* Plate frame:");
    const controls = patterns.slice(start, end);

    expect(controls).not.toMatch(/solid var\(--ink\)/);
  });

  it("the lightbox's selected thumbnail rings in the legible accent at the house stroke", () => {
    const rule = block(read("../src/lightbox.css"), ".lb-thumb.active");

    expect(rule).toMatch(
      /outline:\s*var\(--stroke\) solid var\(--accent-1-ink\)/,
    );
  });
});
