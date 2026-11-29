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

  /* Literals that recurred across files with one meaning now live in
     one primitive each; the files that repeated them read the token. */
  const SHARED: [
    token: string,
    value: string,
    literal: RegExp,
    files: string[],
  ][] = [
    [
      "--corner-straddle",
      "-17px",
      /-17px/,
      ["patterns.css", "plate-modal.css", "popout.css", "path-player.css"],
    ],
    ["--label-straddle", "-12px", /-12px/, ["plate-modal.css", "popout.css"]],
    [
      "--plate-pad",
      "26px 30px",
      /26px 30px/,
      ["patterns.css", "plate-modal.css"],
    ],
    [
      "--plate-pad-phone",
      "16px 9px",
      /16px 9px/,
      ["patterns.css", "plate-modal.css"],
    ],
    ["--veil-blur", "7px", /blur\(7px\)/, ["plate-modal.css", "popout.css"]],
    [
      "--label-pad",
      "2px 8px",
      /padding: 2px 8px/,
      ["code.css", "plate-modal.css", "popout.css"],
    ],
    ["--field-pad", "10px 12px", /10px 12px/, ["patterns.css"]],
    [
      "--tracking-label",
      "0.08em",
      /0\.08em/,
      [
        "patterns.css",
        "code.css",
        "../../astro/src/components/content/Button.astro",
      ],
    ],
    ["--opacity-disabled", "0.5", /opacity: 0\.5;/, ["patterns.css"]],
    [
      "--transition-dock",
      "0.2s ease",
      /0\.2s ease/,
      ["base/scroll-top.css", "../../astro/src/components/ConsentBanner.astro"],
    ],
    [
      "--transition-fade",
      "opacity 0.35s ease",
      /opacity 0\.35s ease/,
      [
        "lightbox.css",
        "patterns.css",
        "../../astro/src/components/PostCard.astro",
      ],
    ],
    [
      "--shadow-text",
      "0 2px 10px rgb(0 0 0 / 65%)",
      /rgb\(0 0 0 \/ 65%\)/,
      ["patterns.css"],
    ],
    [
      "--hairline-width",
      "1px",
      /1px solid var\(--(hairline|code-line|divider-faint)\)/,
      [
        "code.css",
        "prose.css",
        "lightbox.css",
        "../../astro/src/components/Footer.astro",
        "../../astro/src/components/Widget.astro",
      ],
    ],
    [
      "--control-sm",
      "18px",
      /(width|height): 18px/,
      [
        "patterns.css",
        "../../astro/src/components/Meter.astro",
        "../../astro/src/components/content/Palette.astro",
      ],
    ],
  ];

  it.each(SHARED)(
    "%s holds %s, and its files read the token",
    (token, value, literal, files) => {
      const prims = read("../src/tokens/primitives.css");
      const escaped = value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

      expect(prims).toMatch(new RegExp(`${token}:\\s*${escaped};`));

      for (const f of files) {
        const text = read(`../src/${f}`);

        expect(text, f).not.toMatch(literal);
        expect(text, f).toContain(`var(${token})`);
      }
    },
  );
});
