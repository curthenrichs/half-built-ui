/* Print styles, owner rules 2026-12-03: every print rule lives in
   print.css inside @media print, so the screen never changes; printing
   is always light. The browser suite proves the screen is untouched and
   the print rules apply; this pins the source shape that makes that so. */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), "utf-8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

/* The body of the first block after `opener`, braces balanced. */
function blockAfter(css: string, opener: RegExp): string | null {
  const m = opener.exec(css);
  if (!m) return null;
  let depth = 0;

  for (let i = m.index + m[0].length - 1; i < css.length; i++) {
    if (css[i] === "{") depth += 1;

    if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(m.index + m[0].length, i);
    }
  }

  return null;
}

describe("print styles", () => {
  it("print.css holds one layer whose only content is @media print", () => {
    const css = stripComments(read("print.css")).trim();
    expect(css.startsWith("@layer print {")).toBe(true);

    const layer = blockAfter(css, /@layer print \{/) ?? "";
    const media = blockAfter(layer, /@media print \{/);
    expect(media, "an @media print block").not.toBeNull();

    const outside = layer.replace(`@media print {${media ?? ""}}`, "").trim();
    expect(outside, "nothing outside @media print").toBe("");
  });

  it("no other stylesheet has an @media print block", () => {
    const printing = cssFiles(SRC)
      .filter((f) =>
        /@media\s+print\b/.test(stripComments(readFileSync(f, "utf-8"))),
      )
      .map((f) => f.slice(SRC.length).replaceAll("\\", "/"));

    expect(printing).toEqual(["print.css"]);
  });

  it("the print layer sits after the package's components and before the consumer's site layer", () => {
    const order = /@layer ([^;]+);/
      .exec(stripComments(read("layers.css")))?.[1]
      .split(",")
      .map((s) => s.trim());

    expect(order?.slice(-2)).toEqual(["print", "site"]);

    expect(order?.indexOf("print")).toBeGreaterThan(
      order?.indexOf("components.player") ?? 99,
    );
  });

  it("the entry stylesheet imports print.css", () => {
    expect(read("global.css")).toContain('@import "./print.css";');
  });

  it("the dark theme applies on screen only, so printing is always light", () => {
    const css = stripComments(read("tokens/theme-dark.css"));
    const screen = blockAfter(css, /@media screen \{/) ?? "";

    expect(screen).toContain(':root[data-theme="dark"] {');
    expect(css.replace(screen, "")).not.toContain(':root[data-theme="dark"]');
  });

  /* Print repeats code.css's light swap, since CSS cannot apply one rule
     both under data-code-theme="light" and in print; this keeps the two
     identical. */
  it("print's light code swap is the toggle's, declaration for declaration", () => {
    const decls = (css: string, opener: RegExp): string[] =>
      (blockAfter(stripComments(css), opener) ?? "")
        .split(";")
        .map((d) => d.trim())
        .filter(Boolean)
        .sort();

    const toggle = decls(
      read("code.css"),
      /:root\[data-code-theme="light"\] :is\(\.code-island-bar, pre\.astro-code\) \{/,
    );

    const print = decls(
      read("print.css"),
      /\n\s*:is\(\.code-island-bar, pre\.astro-code\) \{/,
    );

    expect(toggle.length).toBe(8);
    expect(print).toEqual(toggle);
  });
});
