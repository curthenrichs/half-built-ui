// @vitest-environment jsdom
/* Shell's consent stamp: part of the inline head script, so it cannot
   import readConsent and repeats its rules in ES5. This runs the stamp
   (test/shell-stamp.ts) and checks it lands on the same answer as
   effectiveConsent. */
import { describe, it, expect, beforeEach } from "vitest";
import { effectiveConsent } from "../src/scripts/consent";
import { runStamp } from "./shell-stamp";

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
  /* [name, stored, gpc, consentVersion, expected]. The stamp runs
     first: effectiveConsent's read deletes an invalid record, so
     reading it first would leave the stamp an empty store. */
  const cases: [
    string,
    unknown,
    boolean | undefined,
    number,
    "all" | "essential",
  ][] = [
    ["unanswered", null, undefined, 1, "essential"],
    [
      "stored all",
      { choice: "all", version: 1, date: "x" },
      undefined,
      1,
      "all",
    ],
    [
      "stored essential",
      { choice: "essential", version: 1, date: "x" },
      undefined,
      1,
      "essential",
    ],
    [
      "wrong version",
      { choice: "all", version: 9, date: "x" },
      undefined,
      1,
      "essential",
    ],
    ["corrupt json", "{nope", undefined, 1, "essential"],
    [
      "unknown choice",
      { choice: "some", version: 1, date: "x" },
      undefined,
      1,
      "essential",
    ],
    ["missing date", { choice: "all", version: 1 }, undefined, 1, "essential"],
    [
      "version 2 record under version 2",
      { choice: "all", version: 2, date: "x" },
      undefined,
      2,
      "all",
    ],
    [
      "version 1 record under version 2",
      { choice: "all", version: 1, date: "x" },
      undefined,
      2,
      "essential",
    ],
    [
      "GPC over a plain all",
      { choice: "all", version: 1, date: "x" },
      true,
      1,
      "essential",
    ],
    [
      "GPC with an all chosen under GPC",
      { choice: "all", version: 1, date: "x", gpc: true },
      true,
      1,
      "all",
    ],
  ];

  for (const [name, stored, gpc, version, expected] of cases) {
    it(`agrees with effectiveConsent: ${name}`, () => {
      if (stored !== null) put(stored);
      setGpc(gpc);

      runStamp({ consentKey: KEY, consentVersion: version });

      const stamped = document.documentElement.dataset.consentState;

      expect(stamped).toBe(expected);
      expect(effectiveConsent({ storageKey: KEY, version })).toBe(stamped);
    });
  }

  it("reads storage only and never writes", () => {
    put("{nope");
    runStamp({ consentKey: KEY });

    expect(localStorage.getItem(KEY)).toBe("{nope");
  });

  it("stamps nothing when the consumer passes no consent key", () => {
    put({ choice: "all", version: 1, date: "x" });
    runStamp({});

    expect(document.documentElement.hasAttribute("data-consent-state")).toBe(
      false,
    );
  });
});
