/* Types for phrases.mjs. The screen-readers-kit test holds the two
   files to the same exports. */
import type { ScreenReaderPlaywright } from "@guidepup/playwright";
import type { TestInfo } from "@playwright/test";

export function normalize(phrase: string): string;

export const says: (phrase: string, ...parts: string[]) => boolean;

export const countSaid: (log: string[], ...parts: string[]) => number;

export function nextUntil(
  sr: ScreenReaderPlaywright,
  parts: string[],
  max?: number,
): Promise<void>;

export function waitHeard(
  sr: ScreenReaderPlaywright,
  parts: string[],
  options?: { times?: number; timeoutMs?: number; since?: number },
): Promise<boolean>;

export const voiceOverPhrase: () => Promise<string>;

export interface Heard {
  heard: boolean;
  /* Every change of phrase, with ms since listening began. */
  timeline: { ms: number; phrase: string }[];
  reads: number;
  readErrors: number;
}

export function listen(
  read: () => Promise<string>,
  parts: string[],
  timeoutMs: number,
): Promise<Heard>;

export interface PressHeard extends Heard {
  /* False when the phrase was already the last one spoken before the
     press, so hearing it would prove nothing. */
  armed: boolean;
  ms: number | null;
}

export function pressAndHear(
  sr: ScreenReaderPlaywright,
  parts: string[],
  timeoutMs?: number,
): Promise<PressHeard>;

export function expectHeardOnPress(
  sr: ScreenReaderPlaywright,
  parts: string[],
): Promise<void>;

export function frontmostApp(): Promise<string>;

export function expectStartsOn(
  sr: ScreenReaderPlaywright,
  parts: string[],
  timeoutMs?: number,
): Promise<void>;

export function saveSpokenLog(
  sr: ScreenReaderPlaywright,
  testInfo: TestInfo,
): Promise<void>;
