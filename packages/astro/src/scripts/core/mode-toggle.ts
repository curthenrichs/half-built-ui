/* A two-mode toggle over one attribute on <html>: the site theme toggle
   (data-theme, dark on) and the code box toggle (data-code-theme, light
   on) are both this. One mode is the attribute, the other its absence,
   so the plain :root rules stay the off mode and the on mode only adds.
   The choice is stored under the consumer's key (no package literal)
   and followed when another tab changes it or a page returns from the
   back/forward cache, where the Shell's pre-paint stamp does not run
   again. A consumer's key and the spec's claim name keep two toggles on
   one page from touching each other. */

import { claim, release, type IslandHandle } from "./island";
import { docOf } from "./dom";

export interface ModeSpec<M extends string> {
  /* The attribute on <html>, "data-theme" or "data-code-theme". */
  attribute: string;
  /* The mode written as the attribute's value. */
  on: M;
  /* The mode the attribute's absence means. */
  off: M;
  /* The island claim name for the toggle's buttons. */
  claim: string;
}

export interface ModeToggleOptions<M extends string> {
  selector: string;
  doc?: Document;
  storage?: Storage | null;
  storageKey?: string;
  /* Each button's action label per current mode: what a press does. */
  labels: Record<M, string>;
}

/* Storage can be absent or throwing (private mode, blocked site data);
   every access is guarded and a bad value reads as no choice, as does a
   missing key. */
export function readMode<M extends string>(
  spec: ModeSpec<M>,
  storage: Storage | null,
  storageKey?: string,
): M | null {
  if (!storageKey) return null;

  try {
    const v = storage?.getItem(storageKey);
    return v === spec.on || v === spec.off ? (v as M) : null;
  } catch {
    return null;
  }
}

/* Without a key the toggle still works for the page and forgets on
   reload, a safe degradation rather than a broken toggle. */
function writeMode(
  storage: Storage | null,
  storageKey: string | undefined,
  mode: string,
): void {
  if (!storageKey) return;

  try {
    storage?.setItem(storageKey, mode);
  } catch {
    /* nothing to do: the choice lives for this page only */
  }
}

export function currentMode<M extends string>(
  doc: Document,
  spec: ModeSpec<M>,
): M {
  return doc.documentElement.getAttribute(spec.attribute) === spec.on
    ? spec.on
    : spec.off;
}

export function applyMode<M extends string>(
  doc: Document,
  spec: ModeSpec<M>,
  mode: M,
): void {
  if (mode === spec.on) {
    doc.documentElement.setAttribute(spec.attribute, spec.on);
  } else doc.documentElement.removeAttribute(spec.attribute);
}

/* An action label says what the button does next; aria-pressed would
   say what it is, and carrying both reads as a contradiction (owner
   ruling on the theme toggle: keep the action label, no aria-pressed). */
function reflect(btn: HTMLButtonElement, label: string): void {
  btn.setAttribute("aria-label", label);
  btn.title = label;
}

/* Each claimed button's own labels, keyed by element: a press anywhere
   relabels every claimed button, and a button mounted with its own
   labels keeps them whichever mount's listener fired. */
const labelsOf = new WeakMap<HTMLButtonElement, Record<string, string>>();

export function safeStorage(doc: Document): Storage | null {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function mountModeToggle<M extends string>(
  root: ParentNode,
  spec: ModeSpec<M>,
  options: ModeToggleOptions<M>,
): IslandHandle {
  const doc = options.doc ?? docOf(root);
  const { selector, storage = safeStorage(doc), storageKey, labels } = options;

  const show = (mode: M): void => {
    applyMode(doc, spec, mode);

    for (const b of doc.querySelectorAll<HTMLButtonElement>(selector)) {
      const own = labelsOf.get(b);
      if (own) reflect(b, own[mode] ?? "");
    }
  };

  const handlers: [HTMLButtonElement, () => void][] = [];

  for (const btn of root.querySelectorAll<HTMLButtonElement>(selector)) {
    if (!claim(btn, spec.claim)) continue;
    labelsOf.set(btn, labels);
    reflect(btn, labels[currentMode(doc, spec)]);

    const onClick = () => {
      const next = currentMode(doc, spec) === spec.on ? spec.off : spec.on;
      show(next);
      writeMode(storage, storageKey, next);
    };

    btn.addEventListener("click", onClick);
    handlers.push([btn, onClick]);
  }

  /* A choice that is gone leaves the page as it is. */
  const follow = (): void => {
    const mode = readMode(spec, storage, storageKey);
    if (mode && mode !== currentMode(doc, spec)) show(mode);
  };

  const onStorage = (e: StorageEvent): void => {
    if (e.key === storageKey) follow();
  };

  const onPageShow = (e: PageTransitionEvent): void => {
    if (e.persisted) follow();
  };

  const win = doc.defaultView;

  if (handlers.length > 0) {
    win?.addEventListener("storage", onStorage);
    win?.addEventListener("pageshow", onPageShow);
  }

  return {
    destroy(): void {
      win?.removeEventListener("storage", onStorage);
      win?.removeEventListener("pageshow", onPageShow);

      for (const [btn, onClick] of handlers) {
        btn.removeEventListener("click", onClick);
        labelsOf.delete(btn);
        release(btn, spec.claim);
      }
    },
  };
}
