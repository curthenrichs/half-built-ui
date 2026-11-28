// @vitest-environment jsdom
/* Shell's consent stamp: an inline head script, so it cannot import
   readConsent and repeats its rules in ES5. This pulls the script out
   of Shell.astro and runs it with the define:vars Astro would inject,
   then checks it lands on the same answer as effectiveConsent. */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveConsent } from "../src/scripts/consent";

/* jsdom swaps import.meta.url for an http URL, so resolve from
   __dirname, which vitest provides. */
const SHELL = readFileSync(
  resolve(__dirname, "../src/components/Shell.astro"),
  "utf-8",
);

function stampSource(): string {
  const m =
    /<script\s+is:inline\s+define:vars=\{\{ consentKey, consentVersion \}\}\s*>([\s\S]*?)<\/script>/.exec(
      SHELL,
    );

  if (!m) throw new Error("consent stamp script missing from Shell.astro");

  return m[1];
}

function runStamp(key: string, version: number): void {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const stamp = new Function("consentKey", "consentVersion", stampSource()) as (
    k: string,
    v: number,
  ) => void;

  stamp(key, version);
}

const KEY = "stamp-key";

function setGpc(on: boolean | undefined): void {
  Object.defineProperty(navigator, "globalPrivacyControl", {
    value: on,
    configurable: true,
  });
}

function put(v: unknown): void {
  localStorage.setItem(KEY, typeof v === "string" ? v : JSON.stringify(v));
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.consentState;
  setGpc(undefined);
});

describe("Shell consent stamp", () => {
  const cases: [string, unknown, boolean | undefined][] = [
    ["unanswered", null, undefined],
    ["stored all", { choice: "all", version: 1, date: "x" }, undefined],
    [
      "stored essential",
      { choice: "essential", version: 1, date: "x" },
      undefined,
    ],
    ["wrong version", { choice: "all", version: 9, date: "x" }, undefined],
    ["corrupt json", "{nope", undefined],
    ["unknown choice", { choice: "some", version: 1, date: "x" }, undefined],
    ["GPC over a plain all", { choice: "all", version: 1, date: "x" }, true],
    [
      "GPC with an all chosen under GPC",
      { choice: "all", version: 1, date: "x", gpc: true },
      true,
    ],
  ];

  for (const [name, stored, gpc] of cases) {
    it(`agrees with effectiveConsent: ${name}`, () => {
      if (stored !== null) put(stored);
      setGpc(gpc);

      const expected = effectiveConsent({ storageKey: KEY });

      runStamp(KEY, 1);

      expect(document.documentElement.dataset.consentState).toBe(expected);
    });
  }

  it("reads storage only and never writes", () => {
    put("{nope");
    runStamp(KEY, 1);

    expect(localStorage.getItem(KEY)).toBe("{nope");
  });

  it("Shell renders the stamp only when consentStorageKey is set", () => {
    expect(SHELL).toMatch(/consentStorageKey\?: string;/);
    expect(SHELL).toMatch(/\{consentStorageKey &&\s*\(?\s*<script/);
  });
});
