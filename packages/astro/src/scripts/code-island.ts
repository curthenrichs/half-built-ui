import { claim, release, type Island, type IslandHandle } from "./core/island";
import { announce, docOf } from "./core/dom";
import { ICON_MOON, ICON_SUN } from "./core/icons";
import { mountModeToggle, type ModeSpec } from "./core/mode-toggle";

export type CodeTheme = "dark" | "light";

/* The code box's own light and dark, independent of the site theme
   (owner, 2026-12-03). Dark is the absence of the attribute, so the
   plain rules stay the dark box; Shell's codeThemeStorageKey stamps a
   stored light choice before paint. */
export const CODE_THEME: ModeSpec<CodeTheme> = {
  attribute: "data-code-theme",
  on: "light",
  off: "dark",
  claim: "code-theme",
};

const CODE_THEME_LABEL: Record<CodeTheme, string> = {
  dark: "Switch code to light",
  light: "Switch code to dark",
};

/* Code island decorator: builds the header bar (filename/language label +
   copy button) above every fenced block in article content. Runs client-side
   from the consumer's layout; extracted to a module so the DOM behavior is
   testable under jsdom (a phase-1 carry-over closed 2026-07-28). */
/* Island contract: mount(root, options?) returns a destroy handle;
   claim() makes a second mount over the same pre a no-op. */
export interface CodeIslandOptions {
  selector?: string;
  copy?: { copy: string; copied: string; failed: string };
  resetMs?: number;
  /* The bar's sun and moon toggle: the key its choice is stored under
     (the same as Shell's codeThemeStorageKey; none, and it flips for
     the page only) and its action labels per current mode. */
  codeTheme?: { storageKey?: string; labels?: Record<CodeTheme, string> };
}

export const mountCodeIslands: Island<CodeIslandOptions> = (
  root,
  options = {},
): IslandHandle => {
  const {
    selector = ".prose pre.astro-code",
    copy = { copy: "COPY", copied: "COPIED", failed: "FAILED" },
    resetMs = 1500,
    codeTheme = {},
  } = options;

  const doc = docOf(root);

  /* timers holds the pending label reset per button, one live at most
     (a second click before it fires would overwrite its id, dropping
     the earlier reference so it could no longer be cleared, which is why
     doCopy clears it before replacing it). A plain mutable box, not a
     field on the mounted entry, so doCopy and destroy() close over the
     same cell and destroy() can cancel it. */
  const mounted: {
    pre: Element;
    bar: HTMLDivElement;
    btn: HTMLButtonElement;
    onClick: () => void;
    timers: { reset: ReturnType<typeof setTimeout> | undefined };
  }[] = [];

  for (const pre of root.querySelectorAll(selector)) {
    if (!claim(pre, "code")) continue;
    const bar = doc.createElement("div");
    bar.className = "code-island-bar";
    const label = doc.createElement("span");

    /* Visually the button's own text already shows the outcome, but a
       screen reader is not sat watching the button: role="status" gets
       the outcome announced as a live region without moving focus. */
    const status = doc.createElement("span");
    status.className = "screen-reader-text";
    status.setAttribute("role", "status");

    const file = pre
      .closest("[data-code-filename]")
      ?.getAttribute("data-code-filename");

    const lang = pre.getAttribute("data-language") ?? "";
    label.textContent = [file, lang].filter(Boolean).join(" · ");
    const btn = doc.createElement("button");
    btn.className = "code-tool code-copy";
    btn.type = "button";
    btn.textContent = copy.copy;

    const timers: { reset: ReturnType<typeof setTimeout> | undefined } = {
      reset: undefined,
    };

    /* The outcome goes to the status line through announce(), which
       never empties it and still changes it when the same words repeat;
       the reset puts back only the button's label. */
    const doCopy = async (): Promise<void> => {
      let outcome: string;

      try {
        await navigator.clipboard.writeText(pre.textContent);
        btn.textContent = copy.copied;
        outcome = copy.copied;
      } catch {
        btn.textContent = copy.failed;
        outcome = copy.failed;
      }

      announce(status, outcome);
      clearTimeout(timers.reset);

      timers.reset = setTimeout(() => {
        btn.textContent = copy.copy;
      }, resetMs);
    };

    const onClick = (): void => {
      void doCopy();
    };

    btn.addEventListener("click", onClick);

    /* COPY and the sun and moon toggle sit together at the bar's end,
       both in the bar's button style (.code-tool); the toggle's glyphs
       take the shared .mode-toggle look. core/mode-toggle wires it below,
       every toggle on the page at once. */
    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "code-tool code-theme mode-toggle";
    toggle.innerHTML = `<span class="mode-toggle-moon">${ICON_MOON}</span><span class="mode-toggle-sun">${ICON_SUN}</span>`;

    const tools = doc.createElement("span");
    tools.className = "code-island-tools";
    tools.append(btn, toggle);
    bar.append(label, tools, status);
    pre.before(bar);
    mounted.push({ pre, bar, btn, onClick, timers });
  }

  const themeToggle = mountModeToggle(root, CODE_THEME, {
    selector: ".code-island-bar .code-theme",
    doc,
    storageKey: codeTheme.storageKey,
    labels: codeTheme.labels ?? CODE_THEME_LABEL,
  });

  return {
    destroy(): void {
      themeToggle.destroy();

      for (const { pre, bar, btn, onClick, timers } of mounted) {
        btn.removeEventListener("click", onClick);
        clearTimeout(timers.reset);
        bar.remove();
        release(pre, "code");
      }
    },
  };
};
