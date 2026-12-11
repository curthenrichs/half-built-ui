/* Types for consent-flows.mjs. */
export interface ConsentCopy {
  skipLabel: string;
  allLabel: string;
  allDone: string;
  hideLabel: string;
  onLabel: string;
  saveLabel: string;
  savedLine: string;
}

export const CONSENT_COPY: ConsentCopy;

export interface ConsentFlowsOptions {
  /* A page, or a list of pages, that shows the banner. Default "/". */
  bannerPath?: string | string[];
  /* The page with ConsentSettings. Default "/cookies/". */
  cookiesPath?: string;
  /* The labels the site passes to the components, where they differ
     from the defaults. */
  copy?: Partial<ConsentCopy>;
}

export function consentFlows(options?: ConsentFlowsOptions): void;
