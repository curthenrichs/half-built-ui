import { describe, it, expect } from "vitest";
import { contrastRatio } from "../src/palette/contrast.ts";
import {
  LIGHT_PAPER,
  DARK_GROUND,
  TINT_MAX,
  tintGround,
} from "../src/palette/grounds.ts";
import {
  derivePalette,
  readBases,
  overrideBlock,
  type PaletteOverride,
} from "../src/palette/derive-palette.ts";

const HEX_RE = /^#[0-9a-f]{6}$/;

/* The light code box sits on paper. Keywords (700), strings (vivid-ink)
   and function names (800) step deeper, at least 1.0 of contrast apart,
   strings at 6:1 or more and function names at 7:1 or more; comments
   clear AA. Pathological bases near black have no room for the steps,
   so they are held to the floors alone. */
const expectLightCodeReads = (p: PaletteOverride, steps = true): void => {
  const keyword = contrastRatio(p["--brand-1-700"], LIGHT_PAPER);
  const string = contrastRatio(p["--brand-1-vivid-ink"], LIGHT_PAPER);
  const fn = contrastRatio(p["--brand-1-800"], LIGHT_PAPER);

  expect(string, "brand-1-vivid-ink on paper").toBeGreaterThanOrEqual(6);
  expect(fn, "brand-1-800 on paper").toBeGreaterThanOrEqual(7);

  if (steps) {
    expect(
      string - keyword,
      "strings a step past keywords",
    ).toBeGreaterThanOrEqual(1);

    expect(
      fn - string,
      "function names a step past strings",
    ).toBeGreaterThanOrEqual(1);
  }

  expect(
    contrastRatio(p["--code-light-comment"], LIGHT_PAPER),
    "code-light-comment on paper",
  ).toBeGreaterThanOrEqual(4.5);
};

/* The light text stops sit on paper and on the accent's own tints,
   the strongest of which is TINT_MAX of the 500 into paper. */
const expectTextStopsHoldOnTints = (p: PaletteOverride): void => {
  for (const n of ["1", "2"] as const) {
    const ink = p[`--brand-${n}-700`];
    const tint = tintGround(p[`--brand-${n}-500`], LIGHT_PAPER, TINT_MAX);

    expect(
      contrastRatio(ink, tint),
      `brand-${n}-700 on its tint`,
    ).toBeGreaterThanOrEqual(4.5);
  }
};

describe("derivePalette", () => {
  it("returns exactly the shipped defaults for the amber/cyan anchor, and they clear the contrast gates", () => {
    const p = derivePalette("#ffaa3c", "#3cc7dd");

    expect(p).toEqual({
      "--brand-1-300": "#ffd18a",
      "--brand-1-500": "#ffaa3c",
      "--brand-1-vivid": "#e07c14",
      "--brand-1-600": "#d1820f",
      "--brand-1-700": "#995a00",
      "--brand-1-vivid-ink": "#904c00",
      "--brand-1-800": "#6c4a00",
      "--brand-2-300": "#8ee6f2",
      "--brand-2-500": "#3cc7dd",
      "--brand-2-700": "#067687",
      "--code-bg": "#1b140c",
      "--code-line": "#3b2e1e",
      "--code-fg": "#e8d9c3",
      "--code-token-comment": "#8e7e67",
      "--code-light-comment": "#81715a",
    });

    expect(
      contrastRatio(p["--brand-1-700"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-2-700"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-2-300"], DARK_GROUND),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-1-600"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(3);

    /* code text reads against the derived code ground */
    expect(
      contrastRatio(p["--brand-1-300"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-1-vivid"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--code-fg"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    /* the shipped comment ink clears the same 4.5 gate (retuned 2026-09-27) */
    expect(
      contrastRatio(p["--code-token-comment"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    /* the two 500 stops echo the inputs */
    expect(contrastRatio(p["--brand-1-500"], "#ffaa3c")).toBeCloseTo(1, 5);
    expect(contrastRatio(p["--brand-2-500"], "#3cc7dd")).toBeCloseTo(1, 5);
    expectTextStopsHoldOnTints(p);
    expectLightCodeReads(p);
  });

  it("clears the contrast gates for a green pair", () => {
    const p = derivePalette("#2f9e44", "#0ca678");

    expect(
      contrastRatio(p["--brand-1-700"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-2-700"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-2-300"], DARK_GROUND),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-1-600"], LIGHT_PAPER),
    ).toBeGreaterThanOrEqual(3);

    expect(
      contrastRatio(p["--brand-1-300"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--brand-1-vivid"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--code-fg"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(
      contrastRatio(p["--code-token-comment"], p["--code-bg"]),
    ).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(p["--brand-1-500"], "#2f9e44")).toBeCloseTo(1, 5);
    expect(contrastRatio(p["--brand-2-500"], "#0ca678")).toBeCloseTo(1, 5);
    expectTextStopsHoldOnTints(p);
    expectLightCodeReads(p);
  });

  it("still clears every threshold for near-white and near-black pathological bases", () => {
    const pairs: [string, string][] = [
      ["#fefefe", "#f0f0ff"],
      ["#050505", "#fefefe"],
      ["#fefefe", "#050505"],
      ["#050505", "#050505"],
    ];

    for (const [base1, base2] of pairs) {
      const p = derivePalette(base1, base2);
      expectTextStopsHoldOnTints(p);
      expectLightCodeReads(p, false);

      expect(
        contrastRatio(p["--brand-1-700"], LIGHT_PAPER),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--brand-2-700"], LIGHT_PAPER),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--brand-2-300"], DARK_GROUND),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--brand-1-600"], LIGHT_PAPER),
      ).toBeGreaterThanOrEqual(3);

      expect(
        contrastRatio(p["--brand-1-300"], p["--code-bg"]),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--brand-1-vivid"], p["--code-bg"]),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--code-fg"], p["--code-bg"]),
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(p["--code-token-comment"], p["--code-bg"]),
      ).toBeGreaterThanOrEqual(4.5);

      for (const value of Object.values(p)) {
        expect(value).toMatch(HEX_RE);
      }
    }
  });

  /* Function names stay a mid-dark amber kin, never near the text's
     near-black, whatever the base's own lightness. */
  it.each([
    ["#2f9e44", "#0ca678"],
    ["#e64980", "#3cc7dd"],
    ["#7048e8", "#3cc7dd"],
    ["#1c7ed6", "#3cc7dd"],
  ])("the light code steps for %s stop near their floors", (b1, b2) => {
    const p = derivePalette(b1, b2);
    const keyword = contrastRatio(p["--brand-1-700"], LIGHT_PAPER);
    const string = contrastRatio(p["--brand-1-vivid-ink"], LIGHT_PAPER);
    const fn = contrastRatio(p["--brand-1-800"], LIGHT_PAPER);

    expect(string).toBeLessThan(Math.max(6, keyword + 1) + 0.5);
    expect(fn).toBeLessThan(Math.max(7, string + 1) + 0.5);
  });

  it("is deterministic", () => {
    const a = derivePalette("#ffaa3c", "#3cc7dd");
    const b = derivePalette("#ffaa3c", "#3cc7dd");
    expect(a).toEqual(b);
  });
});

describe("readBases", () => {
  it("reports both bases passing against the amber/cyan anchor", () => {
    const r = readBases("#ffaa3c", "#3cc7dd");
    expect(r.base1.darkTextPasses).toBe(true);
    expect(r.base2.darkTextPasses).toBe(true);
  });

  it("reports a failing base against DARK_GROUND", () => {
    const r = readBases("#104020", "#0a2a40");
    expect(r.base1.darkTextPasses).toBe(false);
  });

  it("reports base 1 failing as code keyword ink even when the dark ground passes", () => {
    /* The derived code ground is always lighter than DARK_GROUND, so
       this mid-lightness green clears 4.5:1 on the page but not on
       the code block (the 2026-09-06 review's finding). */
    const r = readBases("#408c2d", "#3cc7dd");
    expect(r.base1.darkTextPasses).toBe(true);
    expect(r.base1.codeTextPasses).toBe(false);
    expect(r.base1.codeTextRatio).toBeLessThan(4.5);
  });

  it("reports the anchor passing the code gate against the shipped code ground", () => {
    const r = readBases("#ffaa3c", "#3cc7dd");
    expect(r.base1.codeTextPasses).toBe(true);
  });
});

describe("overrideBlock", () => {
  it("emits every property once, in ramp order, as parseable css lines", () => {
    const p: PaletteOverride = derivePalette("#ffaa3c", "#3cc7dd");
    const block = overrideBlock(p);

    const order = [
      "--brand-1-300",
      "--brand-1-500",
      "--brand-1-vivid",
      "--brand-1-600",
      "--brand-1-700",
      "--brand-1-vivid-ink",
      "--brand-1-800",
      "--brand-2-300",
      "--brand-2-500",
      "--brand-2-700",
      "--code-bg",
      "--code-line",
      "--code-fg",
      "--code-token-comment",
      "--code-light-comment",
    ] as const;

    for (const name of order) {
      const re = new RegExp(`${name}:\\s*${p[name]};`);
      expect(block).toMatch(re);
      const count = block.split(`${name}:`).length - 1;
      expect(count).toBe(1);
    }

    const seenOrder = order.filter((name) => block.includes(`${name}:`));
    expect(seenOrder).toEqual(order);

    const propertyLine =
      /^\s*(--(?:brand-[12]-(?:\d{3}|vivid|vivid-ink)|code-(?:bg|line|fg|token-comment|light-comment))):\s*(#[0-9a-f]{6});$/;

    const lines = block.split("\n").filter((line) => propertyLine.test(line));
    expect(lines).toHaveLength(15);

    for (const line of lines) {
      const m = propertyLine.exec(line);
      expect(m).not.toBeNull();
    }
  });

  it("starts with the generated-at comment and wraps a :root block", () => {
    const p = derivePalette("#ffaa3c", "#3cc7dd");
    const block = overrideBlock(p);

    expect(block).toMatch(
      /^\/\* half-built palette override, generated at ui\.half-built-robots\.com \*\//,
    );

    expect(block).toContain(":root {");
    expect(block.trim().endsWith("}")).toBe(true);
  });
});
