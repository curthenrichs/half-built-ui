/* The cookies page's settings control (ConsentSettings.astro). It
   shows the effective state, saves through the same consent module as
   the banner (so the stamp, the event and an open banner all agree),
   and stays in step when the state changes elsewhere on the page or in
   another tab. Under Global Privacy Control it says the signal is
   being honored and still lets the reader choose all on purpose. */
import { claim, release, type Island, type IslandHandle } from "./core/island";
import { docOf } from "./core/dom";
import {
  CONSENT_EVENT,
  effectiveConsent,
  gpcOn,
  saveConsent,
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

      /* The same words twice are not news to a screen reader: clear the
         line and set it again a moment later so a second save is
         announced too. */
      if (saved) {
        const line = form.dataset.savedLine ?? "";

        if (saved.textContent === "") {
          saved.textContent = line;
        } else {
          saved.textContent = "";

          win?.setTimeout(() => {
            saved.textContent = line;
          }, 100);
        }
      }
    };

    if (gpcLine) gpcLine.hidden = !gpcOn(nav);

    /* Another tab's choice reaches this control even with no banner on
       the page to relay it. */
    const onStorage = (e: StorageEvent): void => {
      if (e.key === null || e.key === storageKey) reflect();
    };

    reflect();
    form.hidden = false;
    form.addEventListener("submit", onSubmit);
    doc.addEventListener(CONSENT_EVENT, reflect);
    win?.addEventListener("storage", onStorage);

    cleanups.push(() => {
      form.removeEventListener("submit", onSubmit);
      doc.removeEventListener(CONSENT_EVENT, reflect);
      win?.removeEventListener("storage", onStorage);
      release(form, "consent-settings");
    });
  }

  return {
    destroy(): void {
      for (const c of cleanups) c();
    },
  };
};
