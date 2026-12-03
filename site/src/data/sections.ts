import type { TocItem } from "@half-built/astro/lib/toc.ts";

/* The page's anchored sections, in the order they render. One list feeds both the <section id> headings in index.astro and
   the TOC's links, so the two can never drift apart. */
export interface SectionEntry {
  id: string;
  title: string;
}

/* The page tells one story (owner, 2026-11-30: "philo first then
   build from the ground up"): why it looks the way it does, how to
   install it, the foundations everything reads, the frame, and then
   the components, small pieces first. Cards is a Components group, not
   a section of its own. The nav lists the four after Philosophy, which
   Home reaches at the top of the page. */
export const SECTIONS: SectionEntry[] = [
  { id: "philosophy", title: "Philosophy" },
  { id: "getting-started", title: "Getting started" },
  { id: "foundations", title: "Foundations" },
  { id: "frame", title: "Frame" },
  { id: "components", title: "Components" },
];

/* Components grouped one level deep (owner, 2026-11-28: "components
   get another level deep for grouping"), small pieces first and
   composed ones last (owner, 2026-12-01). Components stays one section;
   each group is an h3 in index.astro with its parts
   as h4s, and the TOC lists the groups under Components. parts names
   each part's heading, in order. */
export interface GroupEntry {
  id: string;
  title: string;
  parts: string[];
}

export const COMPONENT_GROUPS: GroupEntry[] = [
  {
    id: "forms",
    title: "Forms",
    parts: ["Subscribe", "Button", "Radio and checkbox", "Form fields"],
  },
  {
    id: "feedback",
    title: "Feedback",
    parts: ["Consent banner", "Callout", "Editor's note"],
  },
  {
    id: "content-blocks",
    title: "Content blocks",
    parts: [
      "Popout",
      "Author box",
      "When published and Post link",
      "Group",
      "Code block",
      "Spacer",
      "Quote",
      "Walkthrough and Step",
    ],
  },
  {
    id: "cards",
    title: "Cards",
    parts: ["Post cards", "Derived excerpt", "Category cards"],
  },
  {
    id: "widgets",
    title: "Widgets",
    parts: ["Link list widget and Widget", "Stat ledger", "Meter"],
  },
  {
    id: "media",
    title: "Media",
    parts: [
      "Blog image",
      "Plate frame",
      "Path player",
      "YouTube embed",
      "Gallery",
      "Media text",
    ],
  },
  {
    id: "navigation",
    title: "Navigation",
    parts: ["Pagination", "Post navigation"],
  },
];

/* The h3s of Foundations and Frame, in order, listed under them in the
   TOC (owner, 2026-12-03). */
export const FOUNDATIONS: SectionEntry[] = [
  { id: "colors", title: "Colors" },
  { id: "type", title: "Type" },
  { id: "strokes-and-shadows", title: "Strokes and shadows" },
  { id: "spacing-and-sizes", title: "Spacing and sizes" },
  { id: "motion", title: "Motion" },
  { id: "stacking", title: "Stacking" },
  { id: "breakpoints", title: "Breakpoints" },
  { id: "icons", title: "Icons" },
  { id: "table", title: "Table" },
  { id: "prose-specimen", title: "Prose specimen" },
  { id: "patterns", title: "Patterns" },
];

export const FRAME_PARTS: SectionEntry[] = [
  { id: "header-title-and-search", title: "Header title and search" },
  { id: "two-column-layout", title: "Two-column layout" },
];

export function componentGroup(id: string): GroupEntry {
  const found = COMPONENT_GROUPS.find((g) => g.id === id);

  if (!found) throw new Error(`no component group "${id}"`);

  return found;
}

const TOC_CHILDREN: Partial<Record<string, SectionEntry[]>> = {
  foundations: FOUNDATIONS,
  frame: FRAME_PARTS,
  components: COMPONENT_GROUPS,
};

/* The package Toc's items: the sections, each with its subsections. The
   rail's panel and the inline disclosure under the title both read it. */
export const SECTION_TOC: TocItem[] = SECTIONS.map((s) => ({
  id: s.id,
  text: s.title,
  children: (TOC_CHILDREN[s.id] ?? []).map((c) => ({
    id: c.id,
    text: c.title,
    children: [],
  })),
}));
