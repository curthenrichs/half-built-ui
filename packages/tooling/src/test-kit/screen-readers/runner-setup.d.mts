/* Types for runner-setup.mjs, which is mainly a script. */
export const GUIDEPUP_SETUP: string;

export const READERS: string[];

export function setupPlan(
  reader: string,
  options?: { desktop?: boolean; platform?: string },
): string[][][];
