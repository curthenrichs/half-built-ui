/* Pins for the verbatim move: concrete facts the
   brief calls out so a later edit to these files trips a test instead
   of silently drifting. Not a re-test of the blog's own suite, which
   stays behind in half-built-robots-blog. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "@half-built/tooling/palette";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf-8");

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function walkFiles(root: string, ext: RegExp): string[] {
  const files: string[] = [];

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);

      if (entry.isDirectory()) walk(full);
      else if (ext.test(entry.name)) files.push(full);
    }
  };

  walk(fileURLToPath(new URL(root, import.meta.url)));

  return files;
}

/* Every css file in the package: the prose layout pulls in the tokens,
   the base, the patterns and prose, so a width cap in any of them
   narrows the column. */
const cssFiles = () => walkFiles("../src", /\.css$/);

/* A theme's custom properties with var() chains resolved through the
   primitives, so a contrast pin computes from the shipped hex. */
function themeTokens(theme: string): Map<string, string> {
  const raw = new Map<string, string>();

  for (const file of ["../src/tokens/primitives.css", theme]) {
    for (const m of stripComments(read(file)).matchAll(
      /(--[\w-]+):\s*([^;]+);/g,
    )) {
      raw.set(m[1], m[2].trim());
    }
  }

  const resolve = (name: string, depth = 0): string => {
    const v = raw.get(name);

    if (v === undefined) throw new Error(`${name} undefined`);

    if (depth > 10) throw new Error(`${name} does not resolve`);

    const ref = /^var\((--[\w-]+)\)$/.exec(v);

    return ref ? resolve(ref[1], depth + 1) : v;
  };

  return new Map([...raw.keys()].map((k) => [k, resolve(k)]));
}

function contrastOf(theme: string, fg: string, bg: string): number {
  const t = themeTokens(theme);
  const a = t.get(fg);
  const b = t.get(bg);

  if (!a || !b) throw new Error(`${fg} or ${bg} missing`);

  return contrastRatio(a, b);
}

const LIGHT = "../src/tokens/theme-light.css";
const DARK = "../src/tokens/theme-dark.css";

describe("css pins", () => {
  it("both themes define --focus-ring", () => {
    expect(read("../src/tokens/theme-light.css")).toMatch(/--focus-ring:/);
    expect(read("../src/tokens/theme-dark.css")).toMatch(/--focus-ring:/);
  });

  it("primitives define --z-tooltip and the shared amber accent", () => {
    const prims = read("../src/tokens/primitives.css");
    expect(prims).toMatch(/--z-tooltip:/);
    expect(prims).toMatch(/--brand-1-500: #ffaa3c;/);
  });

  it("breakpoints.css defines the four system breakpoint names", () => {
    const bp = read("../src/tokens/breakpoints.css");

    for (const name of [
      "--bp-phone",
      "--bp-phone-up",
      "--bp-sidebar",
      "--bp-tablet",
    ]) {
      expect(bp, name).toMatch(new RegExp(`@custom-media ${name} `));
    }
  });

  it("toc.css keeps a vh panel height for engines without dvh", () => {
    /* A var() whose fallback holds an unknown unit is invalid at
       computed-value time, which drops max-height to none instead of
       falling back to an earlier declaration (final review
       2026-11-21). So the dvh line sits behind @supports. */
    const css = read("../src/toc.css");

    expect(css).toMatch(
      /max-height: var\(--toc-panel-max-height, calc\(100vh - 6rem\)\);/,
    );

    expect(css).toMatch(
      /@supports \(height: 100dvh\) \{[^}]*\{[^}]*calc\(100dvh - 6rem\)/,
    );

    expect(
      css.replace(/@supports \(height: 100dvh\) \{[^}]*\{[^}]*\}/g, ""),
    ).not.toMatch(/dvh\)/);
  });

  it("prose never caps width (standing owner rule; the only max-width is the img fit)", () => {
    const css = read("../src/prose.css");
    const hits = [...css.matchAll(/max-width[^;]*;/g)].map((m) => m[0]);
    expect(hits).toEqual(["max-width: 100%;"]);
  });

  it("no css file the prose layout uses sizes a width in ch", () => {
    const files = cssFiles();

    expect(files.length).toBeGreaterThan(10);

    const hits: string[] = [];

    for (const file of files) {
      for (const m of stripComments(readFileSync(file, "utf-8")).matchAll(
        /(?:^|[\s;{])(?:(?:max-|min-)?(?:width|inline-size)|flex-basis)\s*:[^;}]*\d(?:\.\d+)?ch\b/g,
      )) {
        hits.push(`${file}: ${m[0].trim()}`);
      }
    }

    expect(hits).toEqual([]);
  });

  it("link-tip hides under the hover-none backstop", () => {
    const css = read("../src/base/link-tip.css");

    const backstopMatch =
      /@media \(hover: none\) \{\s*\.link-tip \{\s*display: none;\s*\}/.exec(
        css,
      );

    expect(backstopMatch).not.toBeNull();
  });

  it("popout.css carries both modes, the scroll lock, and the reduced-motion guard", () => {
    const css = read("../src/popout.css");
    expect(css).toMatch(/@layer components \{/);

    expect(css).toMatch(
      /\.popout\.is-anchored \{[^}]*z-index: var\(--z-popout\);/,
    );

    expect(css).toMatch(/\.popout\.is-sheet \{/);
    expect(css).toMatch(/\.popout::backdrop \{[^}]*var\(--veil\)/);

    expect(css).toMatch(
      /html\.popout-open,\s*html\.popout-open body \{\s*overflow: hidden;/,
    );

    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it("the light focus ring is the amber ink, which clears 3:1 on white", () => {
    expect(read(LIGHT)).toMatch(/--focus-ring: var\(--brand-1-700\);/);
    expect(themeTokens(LIGHT).get("--surface")).toBe("#ffffff");

    expect(
      contrastOf(LIGHT, "--focus-ring", "--surface"),
    ).toBeGreaterThanOrEqual(3);
  });

  it("the light Y track is the teal ink, which clears 3:1 on white", () => {
    expect(read(LIGHT)).toMatch(/--track-y: var\(--brand-2-700\);/);

    expect(contrastOf(LIGHT, "--track-y", "--surface")).toBeGreaterThanOrEqual(
      3,
    );
  });

  it("the code comment ink clears 4.5:1 on the code ground", () => {
    for (const theme of [LIGHT, DARK]) {
      expect(
        contrastOf(theme, "--code-token-comment", "--code-bg"),
        theme,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  /* The light code box is the same in both site themes: its own set of
     roles, and one rule that points every code role at it while
     data-code-theme="light" is on <html> (owner, 2026-12-03). */
  it("both themes define the light code set, and the light rule swaps every code role", () => {
    const set = {
      "--code-light-bg": "var(--white)",
      "--code-light-fg": "var(--code-bg)",
      "--code-light-line": "var(--code-fg)",
      "--code-light-ink": "var(--brand-1-700)",
      "--code-light-keyword": "var(--brand-1-700)",
      "--code-light-function": "var(--brand-1-800)",
      "--code-light-string": "var(--brand-1-vivid-ink)",
      "--code-light-comment": "var(--umber-700)",
    };

    for (const theme of ["theme-light.css", "theme-dark.css"]) {
      const css = read(`../src/tokens/${theme}`);

      for (const [role, value] of Object.entries(set)) {
        expect(css, `${theme} ${role}`).toContain(`${role}: ${value};`);
      }
    }

    const code = read("../src/code.css");

    const rule =
      /:root\[data-code-theme="light"\] :is\(\.code-island-bar, pre\.astro-code\) \{([^}]*)\}/.exec(
        code,
      );

    expect(rule, "the light rule").not.toBeNull();

    for (const role of [
      "--code-bg: var(--code-light-bg)",
      "--code-fg: var(--code-light-fg)",
      "--code-line: var(--code-light-line)",
      "--code-token-keyword: var(--code-light-keyword)",
      "--code-token-function: var(--code-light-function)",
      "--code-token-string: var(--code-light-string)",
      "--code-token-comment: var(--code-light-comment)",
      "color: var(--code-light-ink)",
    ]) {
      expect(rule?.[1], role).toContain(role);
    }
  });

  it("the z ladder keeps its documented order, local rungs below every page rung", () => {
    const prims = read("../src/tokens/primitives.css");

    const z = (name: string): number => {
      const m = new RegExp(`--${name}: (\\d+);`).exec(prims);
      if (!m) throw new Error(`--${name} missing`);
      return Number(m[1]);
    };

    /* The order the css README's Stacking table documents. The local
       rungs come first: they may meet a page layer in the root
       context, and must always lose to it. */
    const order = [
      "z-raised",
      "z-raised-top",
      "z-skip-link",
      "z-scroll-top",
      "z-panel",
      "z-consent",
      "z-popout",
      "z-search-flyout",
      "z-tooltip",
    ];

    const values = order.map(z);

    for (let i = 1; i < values.length; i++) {
      expect(values[i], `--${order[i]} over --${order[i - 1]}`).toBeGreaterThan(
        values[i - 1],
      );
    }
  });

  it("the consent banner rung sits between panels and popouts", () => {
    const prims = read("../src/tokens/primitives.css");

    expect(prims).toMatch(/--z-consent: 19;/);
    expect(prims).toMatch(/--z-popout: 20;/);
  });

  it("focus scrolls clear of the consent banner, and return-to-top rides above it", () => {
    expect(read("../src/base/shell.css")).toMatch(
      /html \{\s*scroll-padding-bottom: calc\(\s*var\(--consent-h, 0px\) \+ min\(var\(--consent-h, 0px\), 16px\)\s*\);/,
    );

    expect(read("../src/base/scroll-top.css")).toMatch(
      /bottom: calc\(var\(--floater-bottom\) \+ var\(--consent-h, 0(px)?\)\);/,
    );
  });

  it("--shadow-up is --shadow cast upward", () => {
    expect(read("../src/tokens/primitives.css")).toMatch(
      /--shadow-up:\s+0 -3px 12px -1px rgb\(7 10 25 \/ 20%\),\s+0 -22px 27px -20px rgb\(7 10 25 \/ 20%\);/,
    );
  });

  it("retired tokens are gone from every css file", () => {
    const retired = [
      "--input-border",
      "--font-size-xxxl",
      "--ink-950",
      "--ink-850",
      "--ink-700",
      "--parchment-dim",
      "--stroke-1",
    ];

    /* Any use, not only a definition: a var(--ink-950) left behind
       resolves to nothing. The astro sources read the same tokens. */
    const files = [
      ...cssFiles(),
      ...walkFiles("../../astro/src", /\.(css|astro|ts)$/),
    ];

    expect(files.length).toBeGreaterThan(30);

    const hits: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, "utf-8");

      for (const t of retired) {
        if (new RegExp(`${t}(?![\\w-])`).test(text)) hits.push(`${file}: ${t}`);
      }
    }

    expect(hits).toEqual([]);
  });

  it("reduced motion turns smooth scrolling off", () => {
    const reset = read("../src/base/reset.css");

    const block =
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n {2}\}/.exec(
        reset,
      );

    expect(block?.[0]).toMatch(/scroll-behavior: auto/);
  });

  it("no raw z-index in the package sources", () => {
    const files = ["../src", "../../astro/src"].flatMap((root) =>
      walkFiles(root, /\.(css|astro)$/),
    );

    expect(files.length).toBeGreaterThan(20);

    const raw: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");

      for (const m of text.matchAll(/z-index:\s*([^;}]+)[;}]/gi)) {
        const value = m[1].trim();

        if (value !== "auto" && !/^var\(--z-[a-z0-9-]+\)$/.test(value)) {
          raw.push(`${file}: ${value}`);
        }
      }
    }

    expect(raw).toEqual([]);
  });

  it("primitives define the local stacking tokens", () => {
    const prims = read("../src/tokens/primitives.css");

    expect(prims).toMatch(/--z-raised: 1;/);
    expect(prims).toMatch(/--z-raised-top: 2;/);
  });

  it("patterns.css defines the image loading state", () => {
    const css = read("../src/patterns.css");

    expect(css).toMatch(/\.img-frame\[data-loading\]/);
    expect(css).toMatch(/\.img-loading-prompt\s*\{[^}]*var\(--accent-1-ink\)/);
    expect(css).toMatch(/\.img-loading\s*\{[^}]*var\(--ink-muted\)/);
    expect(css).toMatch(/\.img-loading\s*\{[^}]*container-type: inline-size/);

    expect(css).toMatch(
      /@container \(width < 12\.6ch\)\s*\{\s*\.img-loading-row\s*\{\s*display: none/,
    );

    expect(css).toMatch(/@keyframes img-loading-dot-[123]\s*\{[^}]*visibility/);

    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\[data-loading\] > \.img-loading \.img-loading-dots i\s*\{[^}]*animation: none/,
    );
  });

  it("lightbox.css hides the viewbox image while it loads", () => {
    expect(read("../src/lightbox.css")).toMatch(
      /\.lb-viewbox\[data-loading\] \.lb-img\s*\{[^}]*opacity: 0/,
    );
  });

  it("the loading frame contains its own layers and animates only while loading", () => {
    const css = read("../src/patterns.css");

    expect(css).toMatch(/\.img-frame\s*\{[^}]*isolation: isolate/);

    /* The dots animate only while their frame is loading. */
    expect(css).toMatch(
      /\[data-loading\] > \.img-loading \.img-loading-dots i\s*\{[^}]*animation-duration: 2s/,
    );

    expect(css).not.toMatch(/^\s*\.img-loading-dots i\s*\{[^}]*animation: 2s/m);
  });

  it("PostCard fades its image in step with the loading frame", () => {
    const card = read("../../astro/src/components/PostCard.astro");

    expect(card).toMatch(
      /\.post-item-image a :global\(img\)\s*\{[^}]*transition:[^;]*var\(--transition-fade\)/,
    );
  });

  /* Non-text contrast (WCAG 1.4.11): a scrollbar's thumb on its track. */
  it.each([
    ["light", "../src/tokens/theme-light.css"],
    ["dark", "../src/tokens/theme-dark.css"],
  ])("the %s scrollbar thumbs clear 3:1 on their tracks", (_, theme) => {
    expect(contrastOf(theme, "--ink-muted", "--band")).toBeGreaterThanOrEqual(
      3,
    );

    expect(
      contrastOf(theme, "--code-token-comment", "--code-line"),
    ).toBeGreaterThanOrEqual(3);
  });
});
