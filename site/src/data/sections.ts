import type { TocItem } from "@half-built/astro/lib/toc.ts";

/* The page's anchored sections, in the order they render. One list feeds both the <section id> headings in index.astro and
   the TOC's links, so the two can never drift apart. */
export interface SectionEntry {
  id: string;
  title: string;
}

/* Five sections since 2026-09-06 (owner call): Navigation, Widgets and
   Content blocks merged into one Components section, because the
   components/ and content/ import split is a packaging detail and not
   a distinction a reader should have to carry. The nav mirrors the
   top four. */
export const SECTIONS: SectionEntry[] = [
  { id: "intro", title: "About" },
  { id: "frame", title: "Frame" },
  { id: "cards", title: "Cards" },
  { id: "components", title: "Components" },
  { id: "css", title: "CSS" },
];

/* Components grouped one level deep (owner, 2026-11-28: "components
   get another level deep for grouping"). Components stays one section,
   per the call above; each group is an h3 in index.astro with its parts
   as h4s, and the TOC lists the groups under Components. parts names
   each part's heading, in order. */
export interface GroupEntry {
  id: string;
  title: string;
  parts: string[];
}

export const COMPONENT_GROUPS: GroupEntry[] = [
  {
    id: "navigation",
    title: "Navigation",
    parts: ["Pagination", "Post navigation"],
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
      "Path player",
      "Plate frame",
      "YouTube embed",
      "Gallery",
      "Blog image",
      "Media text",
    ],
  },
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
];

export function componentGroup(id: string): GroupEntry {
  const found = COMPONENT_GROUPS.find((g) => g.id === id);

  if (!found) throw new Error(`no component group "${id}"`);

  return found;
}

/* The package Toc's items: the sections, with Components' groups as its
   children. The rail's panel and the inline disclosure under the title
   both read it. */
export const SECTION_TOC: TocItem[] = SECTIONS.map((s) => ({
  id: s.id,
  text: s.title,
  children:
    s.id === "components"
      ? COMPONENT_GROUPS.map((g) => ({ id: g.id, text: g.title, children: [] }))
      : [],
}));
