/* The consent banner island (ConsentBanner.astro). The banner renders
   hidden; this reveals it only when the question is unanswered and the
   browser sends no Global Privacy Control, so a returning reader never
   sees it flash.

   While the question is open:
   - a "Skip to cookie choices" link is the first thing in the tab
     order (prepended into #page), and moves focus to the banner;
   - --consent-h on <html> carries the banner's live height, which
     feeds scroll-padding-bottom (so focus is never hidden behind it,
     WCAG 2.4.11) and lifts bottom-docked controls.

   After a choice the question swaps for the confirmation, which takes
   focus, and the choice is announced through the banner's status
   region, which is in the page from the moment the banner shows. The
   confirmation's visible verb is aria-hidden, so the choice is heard
   once. The question leaves the screen at once (the screen-reader-text
   clip) but is hidden only ASK_HIDE_MS later, out of the Tab order
   meanwhile. Hidden at once, the pressed button vanished under NVDA,
   which said "button" and then nothing at all, live regions included,
   on any page where nothing else changed. A page whose embeds rewrote
   themselves on the choice made NVDA recover, which hid the bug on the
   ui home. On a 2-vCPU runner a 0ms wait passed 1 run in 3, and 300,
   800 and 1500ms passed every run (screen-reader runs, 2026-12-08), so
   the wait keeps a margin for slower machines. It closes on the reader's next move: a pointer
   down outside it, Tab moving focus out of it, Escape, or its Hide
   button. Never on a timer (WCAG
   2.2.1). Escape and Hide hand focus to the main content; a click
   outside leaves focus where the reader put it.

   Any [data-consent-open] element in the document reopens the question
   (the YouTube spot's "cookie settings" link). */
import { claim, release, type Island, type IslandHandle } from "./core/island";
import { announce, docOf } from "./core/dom";
import {
  CONSENT_EVENT,
  effectiveConsent,
  gpcOn,
  readConsent,
  saveConsent,
  stampConsent,
  watchConsentStorage,
  type ConsentChoice,
  type ConsentOptions,
} from "./consent";

export interface ConsentBannerOptions {
  /* The element the skip link is prepended into (Shell's #page). */
  pageId?: string;
  /* Where focus goes when the confirmation closes by key or button. */
  mainId?: string;
}

const LEAVE_MS = 220;
const ASK_HIDE_MS = 1000;

export const mountConsentBanner: Island<ConsentBannerOptions> = (
  root,
  options = {},
): IslandHandle => {
  const { pageId = "page", mainId = "primary-content" } = options;
  const doc = docOf(root);
  const win = doc.defaultView;
  const banner = root.querySelector<HTMLElement>("[data-consent-banner]");
  const ask = banner?.querySelector<HTMLElement>("[data-consent-ask]");
  const done = banner?.querySelector<HTMLElement>("[data-consent-done]");
  const verb = banner?.querySelector<HTMLElement>("[data-consent-verb]");
  const status = banner?.querySelector<HTMLElement>("[data-consent-announce]");
  const storageKey = banner?.dataset.storageKey;

  if (
    !banner ||
    !ask ||
    !done ||
    !storageKey ||
    !claim(banner, "consent-banner")
  ) {
    return {
      destroy() {
        /* nothing mounted */
      },
    };
  }

  const opts: ConsentOptions = {
    storageKey,
    version: Number(banner.dataset.version ?? "1") || 1,
  };

  const html = doc.documentElement;
  let skip: HTMLAnchorElement | null = null;
  let leaveTimer: number | undefined;
  let askTimer: number | undefined;

  /* The question is open: shown, and not on its way out. */
  const asking = (): boolean => !ask.hidden && askTimer === undefined;

  const askControls = (): HTMLElement[] => [
    ...ask.querySelectorAll<HTMLElement>("a, button"),
  ];

  const stopAskTimer = (): void => {
    if (askTimer !== undefined) win?.clearTimeout(askTimer);

    askTimer = undefined;
    ask.classList.remove("screen-reader-text");

    for (const el of askControls()) el.removeAttribute("tabindex");
  };

  const leaveAsk = (): void => {
    stopAskTimer();

    if (!win) {
      ask.hidden = true;

      return;
    }

    ask.classList.add("screen-reader-text");

    for (const el of askControls()) el.tabIndex = -1;

    askTimer = win.setTimeout(() => {
      ask.hidden = true;
      stopAskTimer();
    }, ASK_HIDE_MS);
  };

  const measure = (): void => {
    const h = banner.hidden ? 0 : banner.offsetHeight;

    html.style.setProperty("--consent-h", `${String(h)}px`);
  };

  const observer =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);

  observer?.observe(banner);

  const addSkip = (): void => {
    if (skip) return;

    skip = doc.createElement("a");
    skip.className = "skip-link screen-reader-text";
    skip.href = `#${banner.id || "consent-banner"}`;
    skip.textContent = banner.dataset.skipLabel ?? "Skip to cookie choices";

    skip.addEventListener("click", (e) => {
      e.preventDefault();
      banner.focus();
    });

    doc.getElementById(pageId)?.prepend(skip);
  };

  const removeSkip = (): void => {
    skip?.remove();
    skip = null;
  };

  /* No matchMedia (an old or headless engine): skip the animation. */
  const reducedMotion = (): boolean =>
    !win ||
    typeof win.matchMedia !== "function" ||
    win.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const onOutside = (e: Event): void => {
    if (!banner.contains(e.target as Node)) hide(false);
  };

  /* Escape is the confirmation's only while focus is in it, and only
     if no other control (a popout, the menu) has already used it; the
     page's other Escapes never move the reader's focus. */
  const onKey = (e: KeyboardEvent): void => {
    if (
      e.key === "Escape" &&
      !e.defaultPrevented &&
      banner.contains(doc.activeElement)
    ) {
      hide(true);
    }
  };

  /* Tabbing away is the keyboard's outside click: close, leave focus
     where the reader put it. A null target (the window losing focus) is
     not leaving. */
  const onFocusOut = (e: FocusEvent): void => {
    const next = e.relatedTarget;

    if (next instanceof Node && !banner.contains(next)) hide(false);
  };

  const addDismiss = (): void => {
    doc.addEventListener("pointerdown", onOutside, true);
    doc.addEventListener("keydown", onKey);
    banner.addEventListener("focusout", onFocusOut);
  };

  const removeDismiss = (): void => {
    doc.removeEventListener("pointerdown", onOutside, true);
    doc.removeEventListener("keydown", onKey);
    banner.removeEventListener("focusout", onFocusOut);
  };

  function hide(returnFocus: boolean): void {
    if (!banner) return;

    removeDismiss();
    removeSkip();

    /* One leave at a time: a second hide (a cross-tab answer arrives
       through two listeners) must not leave an orphaned timer that
       would hide a banner reopened in the meantime. */
    if (leaveTimer !== undefined) {
      win?.clearTimeout(leaveTimer);
      leaveTimer = undefined;
    }

    if (banner.hidden) return;

    if (returnFocus) {
      const main = doc.getElementById(mainId);

      if (main) {
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");

        main.focus({ preventScroll: true });
      }
    }

    const finish = (): void => {
      banner.hidden = true;
      banner.classList.remove("is-leaving");
      measure();
    };

    html.style.setProperty("--consent-h", "0px");

    if (reducedMotion()) {
      finish();

      return;
    }

    banner.classList.add("is-leaving");
    leaveTimer = win?.setTimeout(finish, LEAVE_MS);
  }

  const showAsk = (): void => {
    if (leaveTimer !== undefined) win?.clearTimeout(leaveTimer);

    removeDismiss();
    banner.classList.remove("is-leaving");
    banner.hidden = false;
    stopAskTimer();
    ask.hidden = false;
    done.hidden = true;
    addSkip();
    measure();
  };

  let choosing = false;

  const choose = (choice: ConsentChoice): void => {
    choosing = true;
    saveConsent(doc, opts, choice);
    choosing = false;
    removeSkip();

    const words =
      (choice === "all"
        ? banner.dataset.allDone
        : banner.dataset.essentialDone) ?? "";

    if (verb) verb.textContent = words;

    leaveAsk();
    done.hidden = false;
    done.focus({ preventScroll: true });
    if (status) announce(status, words);
    measure();
    addDismiss();
  };

  const onBannerClick = (e: Event): void => {
    const t = e.target as Element;
    const btn = t.closest<HTMLElement>("[data-consent]");
    const value = btn?.dataset.consent;

    if (value === "all" || value === "essential") choose(value);

    if (t.closest("[data-consent-hide]")) hide(true);
  };

  const onOpen = (e: Event): void => {
    const t = e.target;

    if (!(t instanceof Element) || !t.closest("[data-consent-open]")) return;

    e.preventDefault();
    showAsk();
    banner.focus({ preventScroll: true });
  };

  banner.addEventListener("click", onBannerClick);
  doc.addEventListener("click", onOpen);

  const stopWatch = watchConsentStorage(doc, opts, () => {
    if (!banner.hidden && asking()) hide(false);
  });

  stampConsent(doc, effectiveConsent(opts));

  /* Answered somewhere else on the page (the cookies page's settings):
     the open question has nothing left to ask. Attached after the
     mount's own stamp, and the banner's own choice is skipped. */
  const onChange = (): void => {
    if (!choosing && !banner.hidden && asking()) hide(false);
  };

  doc.addEventListener(CONSENT_EVENT, onChange);

  if (!gpcOn(win?.navigator) && readConsent(opts) === null) showAsk();
  else measure();

  return {
    destroy(): void {
      if (leaveTimer !== undefined) win?.clearTimeout(leaveTimer);

      stopAskTimer();
      banner.removeEventListener("click", onBannerClick);
      doc.removeEventListener("click", onOpen);
      doc.removeEventListener(CONSENT_EVENT, onChange);
      removeDismiss();
      removeSkip();
      stopWatch();
      observer?.disconnect();
      release(banner, "consent-banner");
    },
  };
};
