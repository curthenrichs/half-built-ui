/* Types for floor.mjs. The engines are the old Playwright releases'
   browser types, passed in from the floor's own install, so they are
   typed only by what the kit calls. */
import type { Server } from "node:http";

export interface FloorEngine {
  launch(): Promise<unknown>;
}

export interface FloorOptions {
  /* The built site: a path or a file URL. */
  dist: string | URL;
  /* Chromium, Firefox and WebKit from the floor's Playwright releases. */
  engines: { chromium: FloorEngine; firefox: FloorEngine; webkit: FloorEngine };
  /* Path to axe-core's axe.min.js. */
  axe: string;
  /* Pages to render, each checked for a header, main and footer box,
     the layered tokens, no sideways scroll and no errors. */
  pages: string[];
  /* Serve this ecosystem.json body to the footer island, then wait on
     each page for the footer to show `text`. */
  ecosystem?: { fixture: string; text: string };
  /* Selectors whose color-mix tint sits behind @supports over a plain
     ground: checked for a ground and AA contrast, both themes, rest and
     hover, at 390px and 1280px on each of fallbackPages. */
  fallbacks?: string[];
  /* Default ["/"]. */
  fallbackPages?: string[];
  /* A page that shows the consent banner. Omit to skip the check. */
  consentPath?: string;
  /* A page with a lightbox link in main. Omit to skip the check. */
  lightboxPath?: string;
  /* A page with lazy images and the selector of a loading frame on it.
     Omit to skip the loading-state checks. */
  imageLoading?: { path: string; target: string };
}

export const FLOOR: Record<string, string>;

export const TYPES: Record<string, string>;

export function serveDist(dist: string | URL): Promise<Server>;

export function floorSuite(options: FloorOptions): void;

/* Flips the root's data-theme and resolves once the color transitions
   it started have finished. Takes a Playwright page. */
export function setTheme(
  page: {
    evaluate<A>(fn: (arg: A) => Promise<void>, arg: A): Promise<void>;
  },
  theme: string,
): Promise<void>;
