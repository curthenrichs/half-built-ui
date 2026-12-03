/* Site identity for the public reference site. Kept separate from the
   content-inventory sample data, which is defined inline in
   index.astro, because Base.astro needs this on every page and the
   content data only on index.astro. */
import type {
  NavItem,
  SocialItem,
  SitemapGroup,
  EcosystemEntry,
} from "@half-built/astro/components/models.ts";
import { ECOSYSTEM_SELF_KEY } from "../lib/ecosystem-config";

export const SITE_NAME = "half-built-ui";
export const TAGLINE = "Every @half-built component on one page.";

/* A generic external-link glyph, not a brand mark: the social row just
   needs to show that icon markup renders, not to represent a real
   profile on a real network. */
const ICON_EXTERNAL =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7" /><path d="M8 7h9v9" /></svg>';

/* "Frame", not "Chrome": the browser wears that word (owner call
   2026-09-06). Section links are rooted ("/#frame", not "#frame") so
   they still reach the index from the sample post page. No Subscribe
   item: the widget renders in its own section, and this site has
   nothing to subscribe to (same call). */
export const NAV: NavItem[] = [
  { label: "Home", href: "/" },
  { label: "Getting started", href: "/#getting-started" },
  { label: "Foundations", href: "/#foundations" },
  { label: "Frame", href: "/#frame" },
  { label: "Components", href: "/#components" },
];

export const SOCIALS: SocialItem[] = [
  {
    label: "Package source",
    href: "https://github.com/curthenrichs/half-built-ui",
    icon: ICON_EXTERNAL,
  },
  {
    label: "Packages on npm",
    href: "https://www.npmjs.com/org/half-built",
    icon: ICON_EXTERNAL,
  },
];

/* The same holder the blog's footer names; the two lines must match. */
export const LEGAL_HOLDER = "Curt Henrichs LLC";

/* Site lists this page's sections, More points off the site (owner
   call 2026-09-06), and Rules holds the policy pages and the MIT
   license, as the blog's footer does (owner call 2026-10-03). Ecosystem
   is the Footer's own fourth column and comes from ECOSYSTEM below. */
export const FOOTER_SITEMAP: SitemapGroup[] = [
  {
    title: "Site",
    collapsible: true,
    phoneOpen: true,
    links: [
      { label: "Philosophy", href: "/#philosophy" },
      { label: "Getting started", href: "/#getting-started" },
      { label: "Foundations", href: "/#foundations" },
      { label: "Frame", href: "/#frame" },
      { label: "Components", href: "/#components" },
    ],
  },
  {
    title: "More",
    collapsible: true,
    links: [
      {
        label: "Source on GitHub",
        href: "https://github.com/curthenrichs/half-built-ui",
        newTab: true,
      },
      {
        label: "@half-built/css",
        href: "https://www.npmjs.com/package/@half-built/css",
        newTab: true,
      },
      {
        label: "@half-built/astro",
        href: "https://www.npmjs.com/package/@half-built/astro",
        newTab: true,
      },
      {
        label: "@half-built/tooling",
        href: "https://www.npmjs.com/package/@half-built/tooling",
        newTab: true,
      },
    ],
  },
  {
    title: "Rules",
    collapsible: true,
    links: [
      { label: "Privacy", href: "/privacy/" },
      { label: "Cookies", href: "/cookies/" },
      { label: "Terms", href: "/terms/" },
      { label: "Accessibility", href: "/accessibility/" },
      {
        label: "MIT License",
        href: "https://github.com/curthenrichs/half-built-ui/blob/main/LICENSE",
      },
    ],
  },
];

/* The satellite baseline (docs/design-record.md, "The ecosystem endpoint"):
   this site plus a pointer home to the blog. The island replaces the
   list with the shared document at runtime; this is what renders with
   JavaScript off, during an outage, or before the endpoint exists.
   Two entries, so it cannot drift far from the truth. */
export const ECOSYSTEM: EcosystemEntry[] = [
  { key: "ui", label: SITE_NAME, href: "/" },
  {
    key: "blog",
    label: "Half-Built Robots",
    href: "https://half-built-robots.com/",
  },
];

/* One definition, in lib/ecosystem-config.ts, which the client script
   also reads. */
export const ECOSYSTEM_SELF = ECOSYSTEM_SELF_KEY;
