// @vitest-environment jsdom
/* The cookies page's settings control (ConsentSettings.astro and
   scripts/consent-settings.ts), against a fixture mirroring the
   component's markup. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mountConsentSettings } from "../src/scripts/consent-settings";
import { mountConsentBanner } from "../src/scripts/consent-banner";
import { CONSENT_EVENT, stampConsent } from "../src/scripts/consent";
import type { IslandHandle } from "../src/scripts/core/island";

const KEY = "settings-test";

const FORM = `
<form class="consent-settings" data-consent-settings data-storage-key="${KEY}" data-version="1"
  data-saved-line="Your cookie settings were saved." hidden>
  <fieldset>
    <legend>Additional cookies</legend>
    <label><input type="radio" name="consent-choice" value="all"> Allow additional cookies</label>
    <label><input type="radio" name="consent-choice" value="essential"> Essential only</label>
  </fieldset>
  <p data-consent-gpc hidden>GPC line</p>
  <button type="submit">Save cookie settings</button>
  <p role="status" data-consent-saved></p>
</form>`;

const BANNER = `
<section id="consent-banner" data-consent-banner data-storage-key="${KEY}" data-version="1" tabindex="-1" hidden>
  <div data-consent-ask><button type="button" data-consent="all">All cookies</button></div>
  <div data-consent-done role="status" tabindex="-1" hidden><span data-consent-verb></span></div>
</section>`;

const handles: IslandHandle[] = [];

/* Document listeners a test adds ride this signal, so afterEach removes
   them even when an assertion fails first. */
let listeners: AbortController;

function radio(value: string): HTMLInputElement {
  const r = document.querySelector<HTMLInputElement>(
    `input[name="consent-choice"][value="${value}"]`,
  );

  if (!r) throw new Error(`no radio ${value}`);

  return r;
}

function submit(): void {
  document
    .querySelector("form")
    ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function setGpc(on: boolean | undefined): void {
  Object.defineProperty(navigator, "globalPrivacyControl", {
    value: on,
    configurable: true,
  });
}

beforeEach(() => {
  listeners = new AbortController();
  document.body.innerHTML = `<div id="page"><div id="primary-content">${FORM}</div>${BANNER}</div>`;
  localStorage.clear();
  delete document.documentElement.dataset.consentState;
  setGpc(undefined);
});

afterEach(() => {
  listeners.abort();
  vi.useRealTimers();
  for (const h of handles.splice(0)) h.destroy();
  vi.restoreAllMocks();
});

describe("consent settings", () => {
  it("checks the radio for the effective state", () => {
    handles.push(mountConsentSettings(document));
    expect(radio("essential").checked).toBe(true);

    for (const h of handles.splice(0)) h.destroy();

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    handles.push(mountConsentSettings(document));
    expect(radio("all").checked).toBe(true);
  });

  it("submit saves, fires consentchange and shows the saved line", () => {
    const fired = vi.fn();

    document.addEventListener(CONSENT_EVENT, fired, {
      signal: listeners.signal,
    });

    handles.push(mountConsentSettings(document));
    radio("all").checked = true;
    submit();

    const rec = JSON.parse(localStorage.getItem(KEY) ?? "{}") as {
      choice?: string;
    };

    expect(rec.choice).toBe("all");
    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(fired).toHaveBeenCalled();

    expect(document.querySelector("[data-consent-saved]")?.textContent).toBe(
      "Your cookie settings were saved.",
    );
  });

  it('data-version="2" reads a stored version 1 answer as unanswered', () => {
    document.querySelector("form")?.setAttribute("data-version", "2");

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    handles.push(mountConsentSettings(document));

    expect(radio("essential").checked).toBe(true);
  });

  it("a data-version that is not a number acts as version 1", () => {
    document.querySelector("form")?.setAttribute("data-version", "abc");

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "x" }),
    );

    handles.push(mountConsentSettings(document));

    expect(radio("all").checked).toBe(true);
  });

  it("the island reveals the form, which stays hidden without it", () => {
    const form = document.querySelector("form");

    expect(form?.hidden).toBe(true);
    handles.push(mountConsentSettings(document));
    expect(form?.hidden).toBe(false);
  });

  /* The line changes at once and never empties: VoiceOver spoke a clear
     as a blank and dropped the words after it (screen-reader trial). */
  it("saving a second time changes the line at once, so it is announced again", () => {
    handles.push(mountConsentSettings(document));

    const line = document.querySelector("[data-consent-saved]");

    radio("all").checked = true;
    submit();
    expect(line?.textContent).toBe("Your cookie settings were saved.");

    radio("essential").checked = true;
    submit();
    expect(line?.textContent).toBe("Your cookie settings were saved. ");
  });

  /* With no banner on the page, the settings control is the only thing
     watching storage, so it restamps the page and fires consentchange:
     the YouTube spots follow too. */
  it("a change in another tab re-checks the radio and restamps the page with no banner on it", () => {
    document.querySelector("[data-consent-banner]")?.remove();
    handles.push(mountConsentSettings(document));
    expect(radio("essential").checked).toBe(true);

    const heard: unknown[] = [];

    document.addEventListener("consentchange", (e) => {
      heard.push((e as CustomEvent<unknown>).detail);
    });

    localStorage.setItem(
      KEY,
      JSON.stringify({ choice: "all", version: 1, date: "2026-11-28" }),
    );

    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(radio("all").checked).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(heard).toEqual(["all"]);
  });

  it("submitting does not navigate", () => {
    handles.push(mountConsentSettings(document));

    const e = new Event("submit", { bubbles: true, cancelable: true });

    document.querySelector("form")?.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it("shows the GPC line under GPC and still saves all when chosen", () => {
    setGpc(true);
    handles.push(mountConsentSettings(document));

    expect(
      document.querySelector<HTMLElement>("[data-consent-gpc]")?.hidden,
    ).toBe(false);

    expect(radio("essential").checked).toBe(true);

    radio("all").checked = true;
    submit();
    expect(document.documentElement.dataset.consentState).toBe("all");
  });

  it("hides the GPC line without GPC", () => {
    handles.push(mountConsentSettings(document));

    expect(
      document.querySelector<HTMLElement>("[data-consent-gpc]")?.hidden,
    ).toBe(true);
  });

  it("a consentchange from elsewhere re-checks the radio", () => {
    handles.push(mountConsentSettings(document));
    stampConsent(document, "all");

    expect(radio("all").checked).toBe(true);
  });

  it("an open banner hides when settings are saved on the same page", () => {
    handles.push(mountConsentBanner(document));
    handles.push(mountConsentSettings(document));

    const banner = document.querySelector<HTMLElement>("[data-consent-banner]");

    expect(banner?.hidden).toBe(false);

    radio("essential").checked = true;
    submit();

    expect(banner?.hidden).toBe(true);
  });
});
