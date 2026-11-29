/* The consent state, one home for what the banner, the settings
   control and the YouTube embeds share.

   The reader's answer is one record under a key the consumer supplies
   (the package bakes in no brand): { choice, version, date, gpc? }.
   The consumer can bump the version; a stored version that does not
   match reads as unanswered, so the reader is asked again. With no
   answer the effective state is "essential", so nothing optional runs
   before a choice.

   Global Privacy Control counts as essential and the banner stays
   away. A reader whose browser sends it can still choose "all" on the
   cookies page on purpose: that record carries gpc: true, and only a
   record made under GPC outranks the signal.

   The state is stamped on <html data-consent-state> (Shell does it
   before paint; see its inline script, which repeats readConsent
   because an inline head script cannot import) and every change fires
   CONSENT_EVENT on the document, so embeds react without a reload. */
import { storedJson } from "./core/storage";

export type ConsentChoice = "essential" | "all";

export interface ConsentRecord {
  choice: ConsentChoice;
  version: number;
  date: string;
  gpc?: boolean;
}

export interface ConsentOptions {
  storageKey: string;
  version?: number;
}

export const CONSENT_EVENT = "consentchange";

const DEFAULT_VERSION = 1;

export function gpcOn(nav: Navigator = navigator): boolean {
  return (
    (nav as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true
  );
}

function store(opts: ConsentOptions) {
  const version = opts.version ?? DEFAULT_VERSION;

  return storedJson<ConsentRecord>(opts.storageKey, (raw) => {
    if (raw === null) return null;

    try {
      const v = JSON.parse(raw) as Partial<ConsentRecord> | null;

      if (
        !v ||
        (v.choice !== "all" && v.choice !== "essential") ||
        v.version !== version ||
        typeof v.date !== "string"
      ) {
        return null;
      }

      return {
        choice: v.choice,
        version: v.version,
        date: v.date,
        ...(v.gpc === true ? { gpc: true } : {}),
      };
    } catch {
      return null;
    }
  });
}

export function readConsent(opts: ConsentOptions): ConsentRecord | null {
  return store(opts).read();
}

export function effectiveConsent(
  opts: ConsentOptions,
  nav: Navigator = navigator,
): ConsentChoice {
  const rec = readConsent(opts);

  if (!rec) return "essential";

  if (gpcOn(nav) && !rec.gpc) return "essential";

  return rec.choice;
}

export function stampConsent(doc: Document, choice: ConsentChoice): void {
  doc.documentElement.dataset.consentState = choice;
  doc.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: choice }));
}

export function saveConsent(
  doc: Document,
  opts: ConsentOptions,
  choice: ConsentChoice,
): void {
  const nav = doc.defaultView?.navigator ?? navigator;

  store(opts).write({
    choice,
    version: opts.version ?? DEFAULT_VERSION,
    date: new Date().toISOString(),
    ...(gpcOn(nav) ? { gpc: true } : {}),
  });

  /* Stamp the choice itself, not a re-read: with storage blocked the
     answer still holds for this page. */
  stampConsent(doc, choice);
}

/* Another tab answered or changed its mind: restamp from storage and
   let the caller hide its banner. Returns the unsubscribe. */
export function watchConsentStorage(
  doc: Document,
  opts: ConsentOptions,
  onAnswered: () => void,
): () => void {
  const win = doc.defaultView;

  if (!win) {
    return () => {
      /* no window, nothing to watch */
    };
  }

  /* A null key is another tab's localStorage.clear(), which removes the
     record too. */
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== opts.storageKey) return;

    const nav = win.navigator;

    stampConsent(doc, effectiveConsent(opts, nav));

    if (readConsent(opts)) onAnswered();
  };

  win.addEventListener("storage", onStorage);

  return () => {
    win.removeEventListener("storage", onStorage);
  };
}
