// @vitest-environment jsdom
/* The consent banner island against a fixture that mirrors
   ConsentBanner.astro's markup. The browser suite on the demo site
   covers the real component: layout, sticky, focus not obscured, axe. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mountConsentBanner } from "../src/scripts/consent-banner";
import { stampConsent } from "../src/scripts/consent";
import type { IslandHandle } from "../src/scripts/core/island";
import { stubResizeObserver } from "../../tooling/src/test-kit/helpers";

const KEY = "banner-test";

const FIXTURE = `
<div id="page">
  <a class="skip-link screen-reader-text" href="#primary-content">Skip to content</a>
  <div id="primary-content"><p>Text</p><button type="button" id="outside">Outside</button>
    <a href="#" id="reopen" data-consent-open>cookie settings</a></div>
  <section id="consent-banner" class="consent-banner" aria-labelledby="consent-title"
    tabindex="-1" data-consent-banner data-storage-key="${KEY}" data-version="1"
    data-skip-label="Skip to cookie choices"
    data-essential-done="You've chosen essential cookies only."
    data-all-done="You've allowed all cookies." hidden>
    <p class="screen-reader-text" role="status" data-consent-announce></p>
    <div class="consent-inner shell" data-consent-ask>
      <h2 id="consent-title">Half-Built Cookies</h2>
      <p>Body. <a href="/cookies/">View cookies</a></p>
      <button type="button" data-consent="essential">Essential only</button>
      <button type="button" data-consent="all">All cookies</button>
    </div>
    <div class="consent-inner shell consent-done" data-consent-done tabindex="-1" hidden>
      <p><span data-consent-verb aria-hidden="true"></span> You can <a href="/cookies/">change your cookie settings</a> at any time.</p>
      <button type="button" data-consent-hide>Hide cookie message</button>
    </div>
  </section>
</div>`;

const q = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);

  if (!el) throw new Error(`missing ${sel}`);

  return el;
};

const banner = () => q("[data-consent-banner]");
const ask = () => q("[data-consent-ask]");
const done = () => q("[data-consent-done]");
const region = () => q("[data-consent-announce]");

const skip = () =>
  document.querySelector<HTMLAnchorElement>('a[href="#consent-banner"]');

function setGpc(on: boolean | undefined): void {
  Object.defineProperty(navigator, "globalPrivacyControl", {
    value: on,
    configurable: true,
  });
}

function store(choice: string): void {
  localStorage.setItem(
    KEY,
    JSON.stringify({ choice, version: 1, date: "2026-11-27" }),
  );
}

let ro: ReturnType<typeof stubResizeObserver>;

let handle: IslandHandle | undefined;

function mount(): IslandHandle {
  handle = mountConsentBanner(document);

  return handle;
}

beforeEach(() => {
  document.body.innerHTML = FIXTURE;
  localStorage.clear();
  delete document.documentElement.dataset.consentState;
  document.documentElement.style.removeProperty("--consent-h");
  setGpc(undefined);
  ro = stubResizeObserver();
});

afterEach(() => {
  handle?.destroy();
  handle = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("consent banner", () => {
  it("shows the question when unanswered and GPC is off", () => {
    mount();

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);
    expect(done().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("essential");
  });

  it("stays hidden when answered", () => {
    store("all");
    mount();

    expect(banner().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("all");
  });

  it("stays hidden when GPC is on, stamps essential, and adds no skip link", () => {
    setGpc(true);
    mount();

    expect(banner().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("essential");
    expect(skip()).toBeNull();
  });

  it('data-version="2" asks again over a stored version 1 answer', () => {
    banner().dataset.version = "2";
    store("all");
    mount();

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);
    expect(document.documentElement.dataset.consentState).toBe("essential");
  });

  it("a data-version that is not a number acts as version 1", () => {
    banner().dataset.version = "abc";
    store("all");
    mount();

    expect(banner().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("all");
  });

  it('adds "Skip to cookie choices" as #page\'s first child while open; activating it focuses the banner', () => {
    mount();

    const link = skip();

    expect(link?.textContent).toBe("Skip to cookie choices");
    expect(q("#page").firstElementChild).toBe(link);

    link?.click();
    expect(document.activeElement).toBe(banner());
  });

  it("the status region is in the banner, outside both panels, and empty while it asks", () => {
    mount();

    expect(banner().hidden).toBe(false);
    expect(region().getAttribute("role")).toBe("status");
    expect(region().parentElement).toBe(banner());
    expect(region().closest("[hidden]")).toBeNull();
    expect(region().textContent).toBe("");
  });

  it("choosing All writes the confirmation into the status region that was already there", () => {
    mount();
    const before = region();
    q('button[data-consent="all"]').click();

    expect(region()).toBe(before);
    expect(region().textContent).toBe("You've allowed all cookies.");
    /* The panel takes focus but is not a second live region, and its
       visible verb is hidden from readers so they hear it once. */
    expect(done().hasAttribute("role")).toBe(false);
    expect(q("[data-consent-verb]").getAttribute("aria-hidden")).toBe("true");
  });

  it("the same choice again, after a reopen, is still a change a reader hears", () => {
    mount();
    q('button[data-consent="all"]').click();
    const first = region().textContent;

    q("#reopen").click();
    q('button[data-consent="all"]').click();

    expect(region().textContent).not.toBe(first);
    expect(region().textContent.trim()).toBe("You've allowed all cookies.");
  });

  it("the question leaves the screen at once but is hidden a second later, out of the Tab order meanwhile", () => {
    vi.useFakeTimers();
    mount();
    q('button[data-consent="all"]').click();

    /* Hidden in the press's own task, the pressed button vanished under
       NVDA, which then spoke nothing at all on a quiet page. */
    expect(ask().classList.contains("screen-reader-text")).toBe(true);
    expect(ask().hidden).toBe(false);
    expect(document.activeElement).toBe(done());

    /* Off screen, so never reachable by Tab, where focus would be
       invisible. */
    const choices = [...ask().querySelectorAll<HTMLElement>("a, button")];

    expect(choices.map((b) => b.tabIndex)).toEqual([-1, -1, -1]);

    vi.advanceTimersByTime(999);
    expect(ask().hidden).toBe(false);

    vi.advanceTimersByTime(1);

    expect(ask().hidden).toBe(true);
    expect(ask().classList.contains("screen-reader-text")).toBe(false);

    expect(choices.map((b) => b.hasAttribute("tabindex"))).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("a reopen before the question is hidden leaves it open", () => {
    vi.useFakeTimers();
    mount();
    q('button[data-consent="all"]').click();
    q("#reopen").click();
    vi.advanceTimersByTime(2000);

    expect(ask().hidden).toBe(false);
    expect(ask().classList.contains("screen-reader-text")).toBe(false);

    expect(
      [...ask().querySelectorAll("a, button")].map((b) =>
        b.hasAttribute("tabindex"),
      ),
    ).toEqual([false, false, false]);

    expect(done().hidden).toBe(true);
  });

  it("choosing All saves, swaps to the confirmation, focuses it, and removes the skip link", () => {
    vi.useFakeTimers();
    mount();
    q('button[data-consent="all"]').click();
    vi.advanceTimersByTime(1000);

    const rec = JSON.parse(localStorage.getItem(KEY) ?? "{}") as {
      choice?: string;
    };

    expect(rec.choice).toBe("all");
    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(ask().hidden).toBe(true);
    expect(done().hidden).toBe(false);
    expect(document.activeElement).toBe(done());

    expect(q("[data-consent-verb]").textContent).toBe(
      "You've allowed all cookies.",
    );

    expect(skip()).toBeNull();
  });

  it('choosing Essential shows "You\'ve chosen essential cookies only."', () => {
    mount();
    q('button[data-consent="essential"]').click();

    expect(q("[data-consent-verb]").textContent).toBe(
      "You've chosen essential cookies only.",
    );

    expect(document.documentElement.dataset.consentState).toBe("essential");
  });

  it("the confirmation does not close on a timer", () => {
    vi.useFakeTimers();
    mount();
    q('button[data-consent="all"]').click();
    vi.advanceTimersByTime(120000);

    expect(banner().hidden).toBe(false);
    expect(done().hidden).toBe(false);
  });

  it("a pointerdown outside closes it and leaves focus alone", () => {
    mount();
    q('button[data-consent="all"]').click();

    const outside = q("#outside");

    outside.focus();
    outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));

    expect(banner().hidden).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it("a pointerdown inside the confirmation keeps it open", () => {
    mount();
    q('button[data-consent="all"]').click();
    done().dispatchEvent(new Event("pointerdown", { bubbles: true }));

    expect(banner().hidden).toBe(false);
  });

  it("Escape closes it and focuses #primary-content without scrolling", () => {
    mount();
    q('button[data-consent="all"]').click();

    const main = q("#primary-content");
    const focus = vi.spyOn(main, "focus");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(banner().hidden).toBe(true);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(main);
  });

  it("Escape with focus outside the banner leaves focus where it is", () => {
    mount();
    q('button[data-consent="all"]').click();

    const outside = q("#outside");

    outside.focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(document.activeElement).toBe(outside);
  });

  it("an Escape another handler already used is left alone", () => {
    mount();
    q('button[data-consent="all"]').click();

    const used = (e: Event): void => {
      e.preventDefault();
    };

    document.addEventListener("keydown", used, true);

    done().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );

    document.removeEventListener("keydown", used, true);

    expect(banner().hidden).toBe(false);
    expect(document.activeElement).toBe(done());
  });

  it("tabbing out of the confirmation closes it and leaves focus alone", () => {
    mount();
    q('button[data-consent="all"]').click();

    const outside = q("#outside");

    outside.focus();

    expect(banner().hidden).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it("Hide closes it and focuses #primary-content", () => {
    mount();
    q('button[data-consent="essential"]').click();
    q("[data-consent-hide]").click();

    expect(banner().hidden).toBe(true);
    expect(document.activeElement).toBe(q("#primary-content"));
  });

  it("Escape does nothing while the question is open", () => {
    mount();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(banner().hidden).toBe(false);
  });

  it("--consent-h is the banner height while open and 0px after close", () => {
    /* A spy on jsdom's own getter, so afterEach's restoreAllMocks puts
       it back even when an assertion fails first. */
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.matches("[data-consent-banner]") ? 96 : 0;
      },
    );

    mount();

    expect(document.documentElement.style.getPropertyValue("--consent-h")).toBe(
      "96px",
    );

    q('button[data-consent="all"]').click();
    q("[data-consent-hide]").click();
    ro.fire();

    expect(document.documentElement.style.getPropertyValue("--consent-h")).toBe(
      "0px",
    );
  });

  it("with motion allowed it slides out first, then hides after the transition", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    mount();
    q('button[data-consent="all"]').click();
    q("[data-consent-hide]").click();

    expect(banner().classList.contains("is-leaving")).toBe(true);
    expect(banner().hidden).toBe(false);

    expect(document.documentElement.style.getPropertyValue("--consent-h")).toBe(
      "0px",
    );

    vi.advanceTimersByTime(220);
    expect(banner().hidden).toBe(true);
    expect(banner().classList.contains("is-leaving")).toBe(false);
  });

  it("a cross-tab answer during the slide-out leaves no stale timer to hide a reopened banner", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    mount();
    store("all");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    vi.advanceTimersByTime(100);
    q("#reopen").click();
    vi.advanceTimersByTime(400);

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);
  });

  it("a reopen during the Hide slide-out stays open and drops the leaving state", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    mount();
    q('button[data-consent="all"]').click();
    q("[data-consent-hide]").click();
    expect(banner().classList.contains("is-leaving")).toBe(true);

    vi.advanceTimersByTime(100);
    q("#reopen").click();

    expect(banner().classList.contains("is-leaving")).toBe(false);

    vi.advanceTimersByTime(400);

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);
    expect(skip()).not.toBeNull();
  });

  it("a [data-consent-open] click reopens the question and focuses the banner", () => {
    store("essential");
    mount();
    expect(banner().hidden).toBe(true);

    q("#reopen").click();

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);
    expect(done().hidden).toBe(true);
    expect(document.activeElement).toBe(banner());
  });

  it("a storage event with an answer hides an open banner", () => {
    mount();
    store("all");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(banner().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("all");
    expect(skip()).toBeNull();
  });

  it("with storage throwing, choosing still hides the question and stamps", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    vi.useFakeTimers();
    mount();
    expect(banner().hidden).toBe(false);

    q('button[data-consent="all"]').click();
    vi.advanceTimersByTime(1000);

    expect(ask().hidden).toBe(true);
    expect(document.documentElement.dataset.consentState).toBe("all");
  });

  it("mounting twice is a no-op", () => {
    mount();

    const second = mountConsentBanner(document);

    expect(document.querySelectorAll('a[href="#consent-banner"]')).toHaveLength(
      1,
    );

    second.destroy();
  });

  it("destroy removes listeners and the skip link, and releases the claim", () => {
    const first = mount();

    expect(skip()).not.toBeNull();

    first.destroy();
    handle = undefined;

    expect(skip()).toBeNull();

    /* The watchers are gone: neither a cross-tab answer nor a page
       stamp touches the open question. */
    store("all");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(banner().hidden).toBe(false);
    expect(document.documentElement.dataset.consentState).toBe("essential");

    stampConsent(document, "all");

    expect(banner().hidden).toBe(false);
    expect(ask().hidden).toBe(false);

    /* The claim is released: a fresh mount works. */
    localStorage.clear();
    mount();

    expect(document.querySelectorAll('a[href="#consent-banner"]')).toHaveLength(
      1,
    );

    q('button[data-consent="essential"]').click();
    expect(done().hidden).toBe(false);
  });
});
