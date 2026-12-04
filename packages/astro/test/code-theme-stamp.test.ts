// @vitest-environment jsdom
/* Shell's code theme stamp: part of the inline head script, so it
   cannot import readMode and repeats its rule in ES5. This runs the
   stamp (test/shell-stamp.ts) and checks it lands where the code bar's
   toggle would: data-code-theme on <html> for a stored "light",
   nothing otherwise. */
import { describe, it, expect, beforeEach } from "vitest";
import { readMode, currentMode } from "../src/scripts/core/mode-toggle";
import { CODE_THEME } from "../src/scripts/code-island";
import { runStamp } from "./shell-stamp";

const KEY = "stamp-code-theme";

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.codeTheme;
});

describe("Shell code theme stamp", () => {
  it.each([
    ["nothing stored", null],
    ["stored light", "light"],
    ["stored dark", "dark"],
    ["a stray value", "sepia"],
  ])("%s lands where the toggle reads", (_, stored) => {
    if (stored !== null) localStorage.setItem(KEY, stored);

    runStamp({ codeThemeKey: KEY });

    const expected = readMode(CODE_THEME, localStorage, KEY) ?? CODE_THEME.off;
    expect(currentMode(document, CODE_THEME)).toBe(expected);
  });

  it("stamps nothing when the consumer passes no code theme key", () => {
    localStorage.setItem(KEY, "light");
    runStamp({});

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });

  it("survives storage that throws", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");

    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });

    try {
      expect(() => {
        runStamp({ codeThemeKey: KEY });
      }).not.toThrow();
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });
});
