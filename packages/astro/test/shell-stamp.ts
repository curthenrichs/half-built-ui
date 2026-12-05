/* Shell's pre-paint stamp, out of Shell.astro and runnable: the one
   inline head script, called with the define:vars Astro would inject.
   The theme, consent and code theme stamp tests all run it this way. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/* jsdom swaps import.meta.url for an http URL, so resolve from
   __dirname, which vitest provides. */
const SHELL = readFileSync(
  resolve(__dirname, "../src/components/Shell.astro"),
  "utf-8",
);

const VARS = ["themeKey", "consentKey", "consentVersion", "codeThemeKey"];

export function stampSource(): string {
  const m =
    /<script\s+is:inline\s+define:vars=\{\{ themeKey, consentKey, consentVersion, codeThemeKey \}\}\s*>([\s\S]*?)<\/script>/.exec(
      SHELL,
    );

  if (!m) throw new Error("pre-paint stamp missing from Shell.astro");

  return m[1];
}

export interface StampVars {
  themeKey?: string;
  consentKey?: string | null;
  consentVersion?: number;
  codeThemeKey?: string | null;
}

export function runStamp(vars: StampVars): void {
  const {
    themeKey = "stamp-theme",
    consentKey = null,
    consentVersion = 1,
    codeThemeKey = null,
  } = vars;

  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const stamp = new Function(...VARS, stampSource()) as (
    ...args: unknown[]
  ) => void;

  /* jsdom has no matchMedia; a test that does not set one gets a
     light system, so the theme part runs as on a real page. */
  const stubbed =
    typeof (window as { matchMedia?: unknown }).matchMedia !== "function";

  if (stubbed) {
    window.matchMedia = (() => ({
      matches: false,
    })) as unknown as typeof window.matchMedia;
  }

  try {
    stamp(themeKey, consentKey, consentVersion, codeThemeKey);
  } finally {
    if (stubbed) delete (window as { matchMedia?: unknown }).matchMedia;
  }
}

/* Shell's inline scripts: the stamp must stay the only one. */
export function inlineScriptCount(): number {
  return (SHELL.match(/<script\s+is:inline/g) ?? []).length;
}
