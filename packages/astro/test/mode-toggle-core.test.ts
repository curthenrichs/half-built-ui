// @vitest-environment jsdom
/* The shared two-mode toggle behind the site theme toggle and the code
   box toggle: one attribute on <html>, its absence the other mode, the
   choice stored under the consumer's key and followed across tabs and
   Back. Two toggles over different attributes never touch each other. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyMode,
  currentMode,
  mountModeToggle as mountOnce,
  readMode,
  type ModeSpec,
} from "../src/scripts/core/mode-toggle";
import type { IslandHandle } from "../src/scripts/core/island";

/* Each test's toggles, destroyed after it so no window listener answers
   a later test's events. */
const mounted: IslandHandle[] = [];

const mountModeToggle = (
  ...args: Parameters<typeof mountOnce>
): IslandHandle => {
  const handle = mountOnce(...args);
  mounted.push(handle);
  return handle;
};

afterEach(() => {
  for (const handle of mounted.splice(0)) handle.destroy();
});

const CODE: ModeSpec<"dark" | "light"> = {
  attribute: "data-code-theme",
  on: "light",
  off: "dark",
  claim: "code-theme",
};

const THEME: ModeSpec<"light" | "dark"> = {
  attribute: "data-theme",
  on: "dark",
  off: "light",
  claim: "theme-toggle",
};

const KEY = "test-code-theme";

const LABELS = { dark: "Switch code to light", light: "Switch code to dark" };

function memory(initial: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(initial));

  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
    clear: () => {
      m.clear();
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

const buttons = () => [
  ...document.querySelectorAll<HTMLButtonElement>(".code-theme"),
];

beforeEach(() => {
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.codeTheme;

  document.body.innerHTML = `
    <button type="button" class="code-theme"></button>
    <button type="button" class="code-theme"></button>
    <button type="button" class="theme-toggle"></button>`;
});

describe("mode toggle core", () => {
  it("reads only the spec's two modes, and nothing without a key", () => {
    expect(readMode(CODE, memory({ [KEY]: "light" }), KEY)).toBe("light");
    expect(readMode(CODE, memory({ [KEY]: "sepia" }), KEY)).toBeNull();
    expect(readMode(CODE, memory({ [KEY]: "light" }))).toBeNull();
    expect(readMode(CODE, null, KEY)).toBeNull();
  });

  it("stamps the on mode as the attribute and the off mode as its absence", () => {
    expect(currentMode(document, CODE)).toBe("dark");
    applyMode(document, CODE, "light");
    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(currentMode(document, CODE)).toBe("light");
    applyMode(document, CODE, "dark");

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });

  it("a click flips the mode, stores it, and relabels every button", () => {
    const storage = memory();

    mountModeToggle(document, CODE, {
      selector: ".code-theme",
      storage,
      storageKey: KEY,
      labels: LABELS,
    });

    expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Switch code to light",
      "Switch code to light",
    ]);

    buttons()[1]?.click();

    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(storage.getItem(KEY)).toBe("light");

    expect(buttons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Switch code to dark",
      "Switch code to dark",
    ]);
  });

  it("two toggles over different attributes stay independent", () => {
    const storage = memory();

    mountModeToggle(document, CODE, {
      selector: ".code-theme",
      storage,
      storageKey: KEY,
      labels: LABELS,
    });

    mountModeToggle(document, THEME, {
      selector: ".theme-toggle",
      storage,
      storageKey: "test-theme",
      labels: { light: "to dark", dark: "to light" },
    });

    buttons()[0]?.click();
    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);

    document.querySelector<HTMLButtonElement>(".theme-toggle")?.click();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(storage.getItem(KEY)).toBe("light");
    expect(storage.getItem("test-theme")).toBe("dark");
  });

  it("follows another tab and a restored page, and stops after destroy", () => {
    const storage = memory();

    const handle = mountModeToggle(document, CODE, {
      selector: ".code-theme",
      storage,
      storageKey: KEY,
      labels: LABELS,
    });

    storage.setItem(KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    expect(document.documentElement.dataset.codeTheme).toBe("light");

    expect(buttons()[0]?.getAttribute("aria-label")).toBe(
      "Switch code to dark",
    );

    storage.setItem(KEY, "dark");

    window.dispatchEvent(
      Object.assign(new Event("pageshow"), { persisted: true }),
    );

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );

    handle.destroy();
    storage.setItem(KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });

  it("claims each button once per spec", () => {
    const options = {
      selector: ".code-theme",
      storage: memory(),
      storageKey: KEY,
      labels: LABELS,
    };

    mountModeToggle(document, CODE, options);
    mountModeToggle(document, CODE, options);
    buttons()[0]?.click();

    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(buttons()[0]?.hasAttribute("data-island-code-theme")).toBe(true);
  });
});
