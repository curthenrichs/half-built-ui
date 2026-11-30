/* The cookies page's settings control (ConsentSettings.astro). It
   shows the effective state, saves through the same consent module as
   the banner (so the stamp, the event and an open banner all agree),
   and stays in step when the state changes elsewhere on the page or in
   another tab. Under Global Privacy Control it says the signal is
   being honored and still lets the reader choose all on purpose. */
import { claim, release, type Island, type IslandHandle } from "./core/island";
import { announce, docOf } from "./core/dom";
import {
  CONSENT_EVENT,
  effectiveConsent,
  gpcOn,
  saveConsent,
  watchConsentStorage,
  type ConsentOptions,
} from "./consent";

export const mountConsentSettings: Island = (root): IslandHandle => {
  const doc = docOf(root);
  const cleanups: (() => void)[] = [];

  for (const form of root.querySelectorAll<HTMLFormElement>(
    "form[data-consent-settings]",
  )) {
    const storageKey = form.dataset.storageKey;

    if (!storageKey || !claim(form, "consent-settings")) continue;

    const opts: ConsentOptions = {
      storageKey,
      version: Number(form.dataset.version ?? "1") || 1,
    };

    const saved = form.querySelector<HTMLElement>("[data-consent-saved]");
    const gpcLine = form.querySelector<HTMLElement>("[data-consent-gpc]");
    const win = doc.defaultView;
    const nav = win?.navigator;

    /* An event carries the new state, which with storage blocked may
       not be readable back; otherwise read the effective state. */
    const reflect = (e?: Event): void => {
      const detail = (e as CustomEvent<unknown> | undefined)?.detail;

      const state =
        detail === "all" || detail === "essential"
          ? detail
          : effectiveConsent(opts, nav);

      for (const r of form.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]',
      )) {
        r.checked = r.value === state;
      }
    };

    const onSubmit = (e: Event): void => {
      e.preventDefault();

      const picked = form.querySelector<HTMLInputElement>(
        'input[type="radio"]:checked',
      )?.value;

      if (picked !== "all" && picked !== "essential") return;

      saveConsent(doc, opts, picked);

      /* announce() makes a second save heard too. */
      if (saved) announce(saved, form.dataset.savedLine ?? "");
    };

    if (gpcLine) gpcLine.hidden = !gpcOn(nav);

    /* Another tab's choice reaches the page even with no banner on it
       to relay it: the watcher restamps and fires consentchange, which
       reflect (below) and the YouTube spots both follow. */
    const stopWatch = watchConsentStorage(doc, opts, () => {
      /* reflect runs on the consentchange the stamp fires */
    });

    reflect();
    form.hidden = false;
    form.addEventListener("submit", onSubmit);
    doc.addEventListener(CONSENT_EVENT, reflect);

    cleanups.push(() => {
      form.removeEventListener("submit", onSubmit);
      doc.removeEventListener(CONSENT_EVENT, reflect);
      stopWatch();
      release(form, "consent-settings");
    });
  }

  return {
    destroy(): void {
      for (const c of cleanups) c();
    },
  };
};
