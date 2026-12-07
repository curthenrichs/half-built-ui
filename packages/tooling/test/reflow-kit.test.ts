import { describe, it, expect } from "vitest";
import { REFLOW_CONDITIONS } from "../src/test-kit/reflow.ts";

/* The conditions carry WCAG's own numbers; a consumer's suite inherits
   them, so they are pinned here. sideways() and reflowPage() run in
   the demo's browser suite (site/test/demo-coverage.test.ts). */
describe("reflow kit", () => {
  const byLabel = Object.fromEntries(
    REFLOW_CONDITIONS.map((c) => [c.label, c]),
  );

  it("has the three conditions", () => {
    expect(Object.keys(byLabel)).toEqual([
      "a 320px window",
      "text spacing (WCAG 1.4.12)",
      "200% text (WCAG 1.4.4)",
    ]);
  });

  it("1.4.10: a 320 CSS px window with no added style", () => {
    expect(byLabel["a 320px window"]).toMatchObject({ width: 320, css: "" });
  });

  it("1.4.12: line height 1.5, letters 0.12em, words 0.16em, paragraphs 2em", () => {
    const { css } = byLabel["text spacing (WCAG 1.4.12)"];

    expect(css).toContain("line-height: 1.5 !important");
    expect(css).toContain("letter-spacing: 0.12em !important");
    expect(css).toContain("word-spacing: 0.16em !important");
    expect(css).toContain("p { margin-bottom: 2em !important; }");
  });

  it("1.4.4: text at 200%", () => {
    expect(byLabel["200% text (WCAG 1.4.4)"].css).toBe(
      "html { font-size: 200% !important; }",
    );
  });
});
