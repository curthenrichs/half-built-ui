// @vitest-environment jsdom
/* Shell's code theme stamp: an inline head script, so it cannot import
   readMode and repeats its rule in ES5. This pulls the script out of
   Shell.astro, runs it with the define:vars Astro would inject, and
   checks it lands where the code bar's toggle would: data-code-theme
   on <html> for a stored "light", nothing otherwise. */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readMode, currentMode } from "../src/scripts/core/mode-toggle";
import { CODE_THEME } from "../src/scripts/code-island";

/* jsdom swaps import.meta.url for an http URL, so resolve from
   __dirname, which vitest provides. */
const SHELL = readFileSync(
  resolve(__dirname, "../src/components/Shell.astro"),
  "utf-8",
);

function stampSource(): string {
  const m =
    /\{codeThemeStorageKey && <script\s+is:inline\s+define:vars=\{\{ codeThemeKey: codeThemeStorageKey \}\}\s*>([\s\S]*?)<\/script>\}/.exec(
      SHELL,
    );

  if (!m) throw new Error("code theme stamp missing from Shell.astro");

  return m[1];
}

function runStamp(key: string): void {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const stamp = new Function("codeThemeKey", stampSource()) as (
    k: string,
  ) => void;

  stamp(key);
}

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

    runStamp(KEY);

    const expected = readMode(CODE_THEME, localStorage, KEY) ?? CODE_THEME.off;
    expect(currentMode(document, CODE_THEME)).toBe(expected);
  });

  it("is only emitted when the consumer passes a key", () => {
    expect(SHELL).toMatch(/codeThemeStorageKey\?: string;/);
    expect(stampSource()).toContain('"light"');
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
        runStamp(KEY);
      }).not.toThrow();
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });
});
