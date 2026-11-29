// @vitest-environment jsdom
/* The consent state: the stored record, the version gate, GPC, the
   <html data-consent-state> stamp and the consentchange event. The
   banner, the settings control and the embeds all read it. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  CONSENT_EVENT,
  effectiveConsent,
  gpcOn,
  readConsent,
  saveConsent,
  watchConsentStorage,
  type ConsentChoice,
} from "../src/scripts/consent";

const KEY = "test-consent";
const OPTS = { storageKey: KEY };

function setGpc(on: boolean | undefined): void {
  Object.defineProperty(navigator, "globalPrivacyControl", {
    value: on,
    configurable: true,
  });
}

/* Every document listener a test adds rides this signal, so afterEach
   removes it even when an assertion fails first. */
let listeners: AbortController;

beforeEach(() => {
  listeners = new AbortController();
  localStorage.clear();
  delete document.documentElement.dataset.consentState;
  setGpc(undefined);
});

afterEach(() => {
  listeners.abort();
  vi.restoreAllMocks();
});

describe("consent state", () => {
  it("readConsent returns the record for a matching version", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "2026-11-27" }),
    );

    expect(readConsent(OPTS)?.choice).toBe("all");
  });

  it("a version mismatch or corrupt JSON reads as unanswered", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    expect(readConsent({ storageKey: KEY, version: 2 })).toBeNull();

    localStorage.setItem(KEY, "{not json");
    expect(readConsent(OPTS)).toBeNull();

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "maybe", version: 1, date: "x" }),
    );

    expect(readConsent(OPTS)).toBeNull();
  });

  it("effectiveConsent is essential when unanswered", () => {
    expect(effectiveConsent(OPTS)).toBe("essential");
  });

  it("GPC forces essential even over a stored all", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    setGpc(true);

    expect(gpcOn()).toBe(true);
    expect(effectiveConsent(OPTS)).toBe("essential");
  });

  it("saveConsent writes {choice, version, date}, stamps data-consent-state, and fires consentchange with the choice", () => {
    const seen: ConsentChoice[] = [];

    document.addEventListener(
      CONSENT_EVENT,
      (e) => {
        seen.push((e as CustomEvent<ConsentChoice>).detail);
      },
      { signal: listeners.signal },
    );

    saveConsent(document, { storageKey: KEY, version: 3 }, "all");

    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as {
      choice: string;
      version: number;
      date: string;
    };

    expect(stored.choice).toBe("all");
    expect(stored.version).toBe(3);
    expect(Number.isNaN(Date.parse(stored.date))).toBe(false);
    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(seen).toEqual(["all"]);
  });

  it("a saved all under GPC is the reader's own choice and counts", () => {
    setGpc(true);
    saveConsent(document, OPTS, "all");

    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(readConsent(OPTS)?.gpc).toBe(true);
    expect(effectiveConsent(OPTS)).toBe("all");
  });

  it("a throwing storage degrades: readConsent is null and saveConsent still stamps and fires", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    const fired = vi.fn();

    document.addEventListener(CONSENT_EVENT, fired, {
      signal: listeners.signal,
    });

    expect(readConsent(OPTS)).toBeNull();

    expect(() => {
      saveConsent(document, OPTS, "essential");
    }).not.toThrow();

    expect(document.documentElement.dataset.consentState).toBe("essential");
    expect(fired).toHaveBeenCalled();
  });

  it("watchConsentStorage stamps and calls onAnswered on a storage event for its key, and ignores other keys", () => {
    const answered = vi.fn();
    const stop = watchConsentStorage(document, OPTS, answered);

    window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    expect(answered).not.toHaveBeenCalled();

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(answered).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.consentState).toBe("all");

    stop();
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    expect(answered).toHaveBeenCalledTimes(1);
  });

  it("watchConsentStorage stamps essential and does not call onAnswered when another tab removes the key", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    document.documentElement.dataset.consentState = "all";

    const answered = vi.fn();
    const stop = watchConsentStorage(document, OPTS, answered);

    localStorage.removeItem(KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(document.documentElement.dataset.consentState).toBe("essential");
    expect(answered).not.toHaveBeenCalled();
    stop();
  });

  it("watchConsentStorage restamps when another tab clears all of storage", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    document.documentElement.dataset.consentState = "all";

    const answered = vi.fn();
    const stop = watchConsentStorage(document, OPTS, answered);

    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));

    expect(document.documentElement.dataset.consentState).toBe("essential");
    expect(answered).not.toHaveBeenCalled();
    stop();
  });
});
