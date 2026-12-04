/* Day/night toggle (owner request 2026-08-25): the header button next to
   the date stamp flips data-theme on <html> between light and dark and
   remembers the choice. The first paint is handled by the inline stamp in
   Shell.astro's head, which reads the same storage key (or, with nothing
   stored, the system preference), so there is no flash of the wrong
   theme; this island wires the button, and takes up a theme chosen on
   another page of the site. Shape follows the library's
   mount(root, options?) contract: idempotent, and it returns a
   destroy handle. The storage key is a mount option, not a package
   literal; each consumer passes its own storage key. The behavior is
   the shared two-mode toggle in core/mode-toggle.ts, which the code
   box's toggle uses too. */

import type { Island } from "./core/island";
import { docOf } from "./core/dom";
import {
  applyMode,
  currentMode,
  mountModeToggle,
  readMode,
  type ModeSpec,
} from "./core/mode-toggle";

export type Theme = "light" | "dark";

/* Light is the absence of the attribute, so the light theme stays the
   plain :root definition and the dark file only ever adds. */
const THEME: ModeSpec<Theme> = {
  attribute: "data-theme",
  on: "dark",
  off: "light",
  claim: "theme-toggle",
};

const LABEL: Record<Theme, string> = {
  light: "Switch to dark mode",
  dark: "Switch to light mode",
};

export function readStored(
  storage: Storage | null,
  storageKey?: string,
): Theme | null {
  return readMode(THEME, storage, storageKey);
}

export function current(doc: Document): Theme {
  return currentMode(doc, THEME);
}

export function apply(doc: Document, theme: Theme): void {
  applyMode(doc, THEME, theme);
}

export interface ThemeToggleOptions {
  selector?: string;
  doc?: Document;
  storage?: Storage | null;
  /* No default: the toggle bakes in no brand's key. Pass the site's
     key to persist a choice; omit it and the toggle still works for
     the page, it just forgets on reload. */
  storageKey?: string;
  /* Button aria-label/title text per theme, defaulting to the English
     day/night pair above. */
  labels?: Record<Theme, string>;
}

export const mountThemeToggle: Island<ThemeToggleOptions> = (
  root,
  options = {},
) =>
  mountModeToggle(root, THEME, {
    selector: options.selector ?? ".theme-toggle",
    doc: options.doc ?? docOf(root),
    storage: options.storage,
    storageKey: options.storageKey,
    labels: options.labels ?? LABEL,
  });
