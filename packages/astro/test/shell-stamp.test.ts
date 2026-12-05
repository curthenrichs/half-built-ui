// @vitest-environment jsdom
/* Shell's pre-paint stamp: the theme part, and the rule that it is the
   shell's one inline script, so a consumer page carries one stamp
   however many it opts into. The consent and code theme parts have
   their own files. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { runStamp, inlineScriptCount } from "./shell-stamp";

const KEY = "stamp-theme";

function systemDark(on: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: on && query === "(prefers-color-scheme: dark)",
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe("Shell pre-paint stamp", () => {
  it.each([
    ["nothing stored, light system", null, false, undefined],
    ["nothing stored, dark system", null, true, "dark"],
    ["stored dark", "dark", false, "dark"],
    ["stored light over a dark system", "light", true, undefined],
  ])("theme: %s", (_, stored, dark, expected) => {
    if (stored !== null) localStorage.setItem(KEY, stored);
    systemDark(dark);

    runStamp({ themeKey: KEY });

    expect(document.documentElement.dataset.theme).toBe(expected);
  });

  it("is the shell's only inline script", () => {
    expect(inlineScriptCount()).toBe(1);
  });
});
