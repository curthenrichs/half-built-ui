/* Pieces that used to be hand-copied in several places, pinned to their
   one home (owner, 2026-11-29: use existing patterns whole). A summary
   without the disclosure marker is .summary-plain in patterns.css; a
   color swatch on the demo site is .demo-swatch in site.css, and its
   quiet underlined summary is .demo-quiet-summary there. A long word
   wraps with .wrap-anywhere, which carries the floor engine's fallback
   (owner, 2026-11-30: shared pattern, not copies). A list without
   bullets or indent is .list-plain (owner, 2026-12-02). The sun and moon
   box's look is .mode-toggle, shared by the site theme toggle and the
   code box toggle (owner, 2026-12-03). A browser test stops
   motion with the test kit's stopMotion, never a style of its own. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    if (statSync(path).isDirectory()) return files(path);

    return /\.(css|astro)$/.test(name) ? [path] : [];
  });
}

const SOURCES = ["packages/css/src", "packages/astro/src", "site/src"].flatMap(
  (d) => files(join(ROOT, d)),
);

const rel = (path: string): string =>
  path.slice(ROOT.length).replaceAll("\\", "/");

describe("pattern reuse", () => {
  it("only .summary-plain hides a summary's disclosure marker", () => {
    const hiding = SOURCES.filter((f) =>
      readFileSync(f, "utf-8").includes("::-webkit-details-marker"),
    ).map(rel);

    expect(hiding).toEqual(["packages/css/src/patterns.css"]);
  });

  it("only .wrap-anywhere writes the anywhere wrap and its fallback", () => {
    const wrapping = SOURCES.filter((f) =>
      /overflow-wrap:\s*anywhere|word-break:\s*break-word/.test(
        readFileSync(f, "utf-8"),
      ),
    ).map(rel);

    /* print.css wraps table cells anywhere so a wide table fits the
       paper; it cannot wear the class on markup it does not own. */
    expect(wrapping).toEqual([
      "packages/css/src/patterns.css",
      "packages/css/src/print.css",
    ]);
  });

  it("only .list-plain and .summary-plain drop list markers", () => {
    const rules = SOURCES.flatMap((f) =>
      [...readFileSync(f, "utf-8").matchAll(/^\s*([^{}\n]+)\{([^}]*)\}/gm)]
        .filter((m) => /list-style(-type)?:\s*none/.test(m[2]))
        .map((m) => `${rel(f)} ${m[1].trim()}`),
    );

    expect(rules).toEqual([
      "packages/css/src/patterns.css .summary-plain",
      "packages/css/src/patterns.css .list-plain",
    ]);
  });

  it("only .mode-toggle fills the sun and moon glyphs", () => {
    const filling = SOURCES.filter((f) =>
      /(moon|sun)[^{]*\{[^}]*\bfill:/.test(readFileSync(f, "utf-8")),
    ).map(rel);

    expect(filling).toEqual(["packages/css/src/patterns.css"]);
  });

  it("only the test kit writes the browser tests' motion stop", () => {
    const scripts = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (name === "node_modules") return [];
        if (statSync(path).isDirectory()) return scripts(path);
        return /\.(ts|mjs)$/.test(name) ? [path] : [];
      });

    const stopping = [
      "site/test",
      "site/floor",
      "site/sr",
      "packages/tooling/src",
    ]
      .flatMap((d) => scripts(join(ROOT, d)))
      .filter((f) =>
        /transition:\s*none\s*!important/.test(readFileSync(f, "utf-8")),
      )
      .map(rel);

    expect(stopping).toEqual([
      "packages/tooling/src/test-kit/browser-server.ts",
    ]);
  });

  it("one rule draws the quiet underlined summary", () => {
    const rules = SOURCES.flatMap((f) =>
      [...readFileSync(f, "utf-8").matchAll(/^\s*([^{}\n]+)\{([^}]*)\}/gm)]
        .filter(
          (m) =>
            m[1].includes("summary") &&
            /text-decoration:\s*underline/.test(m[2]),
        )
        .map((m) => `${rel(f)} ${m[1].trim()}`),
    );

    expect(rules).toEqual(["site/src/styles/site.css .demo-quiet-summary"]);
  });

  it("the demo site draws a color swatch with one rule", () => {
    const rules = SOURCES.flatMap((f) =>
      [...readFileSync(f, "utf-8").matchAll(/^\s*\.([\w-]*swatch)\s*\{/gm)].map(
        (m) => `${rel(f)} .${m[1]}`,
      ),
    );

    expect(rules).toEqual(["site/src/styles/site.css .demo-swatch"]);
  });
});
