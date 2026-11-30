import { claim, release, type Island, type IslandHandle } from "./core/island";
import { announce, docOf } from "./core/dom";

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
}

export const mountCodeIslands: Island<CodeIslandOptions> = (
  root,
  options = {},
): IslandHandle => {
  const {
    selector = ".prose pre.astro-code",
    copy = { copy: "COPY", copied: "COPIED", failed: "FAILED" },
    resetMs = 1500,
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
    btn.className = "code-copy";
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
    bar.append(label, btn, status);
    pre.before(bar);
    mounted.push({ pre, bar, btn, onClick, timers });
  }

  return {
    destroy(): void {
      for (const { pre, bar, btn, onClick, timers } of mounted) {
        btn.removeEventListener("click", onClick);
        clearTimeout(timers.reset);
        bar.remove();
        release(pre, "code");
      }
    },
  };
};
