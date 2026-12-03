/* The tokens the page shows outside Colors and Type, and the ones it
   leaves out on purpose. Names and notes only: TokenTable reads each
   value from the token sheets. demo-coverage fails on a token that is
   in none of these lists, so a new one is shown or marked internal. */
export interface TokenEntry {
  name: string;
  note: string;
}

export const STROKES_AND_SHADOWS: TokenEntry[] = [
  { name: "--stroke", note: "The outline of most boxes" },
  {
    name: "--stroke-heavy",
    note: "The post navigation box and the line under a table head",
  },
  { name: "--stroke-2", note: "The width behind --stroke" },
  { name: "--stroke-3", note: "The width behind --stroke-heavy" },
  { name: "--hairline-width", note: "Dividers inside a box" },
  { name: "--shadow", note: "Plates and popouts" },
  { name: "--shadow-up", note: "The consent banner" },
];

export const SPACING_AND_SIZES: TokenEntry[] = [
  { name: "--shell-max", note: "The widest the page column gets" },
  { name: "--shell-pad", note: "The gutter beside the page column" },
  { name: "--header-clear", note: "The space between header and content" },
  { name: "--column-gap", note: "The gap between main column and sidebar" },
  { name: "--frame-pad", note: "Padding inside a framed box" },
  {
    name: "--dock-bottom",
    note: "The room a site's pinned control takes, set by the site",
  },
  { name: "--floater-size", note: "The size of a floating corner control" },
  { name: "--floater-bottom", note: "Its distance from the window's bottom" },
  { name: "--floater-side", note: "Its distance from the window's side" },
];

export const MOTION: TokenEntry[] = [
  { name: "--transition", note: "Hover changes" },
  {
    name: "--transition-dock",
    note: "The scroll-to-top button and the consent banner",
  },
];

export const STACKING: TokenEntry[] = [
  { name: "--z-raised", note: "A part over its component's other parts" },
  { name: "--z-raised-top", note: "A part over a raised one" },
  { name: "--z-skip-link", note: "The skip link" },
  { name: "--z-scroll-top", note: "The scroll-to-top button" },
  { name: "--z-panel", note: "A site's fixed or sticky control panel" },
  { name: "--z-consent", note: "The consent banner" },
  { name: "--z-popout", note: "The popout's anchored box" },
  {
    name: "--z-search-flyout",
    note: "The header's search flyout and mobile menu",
  },
  { name: "--z-tooltip", note: "Link tips" },
];

export const BREAKPOINTS: TokenEntry[] = [
  {
    name: "--bp-phone",
    note: "The header's top band is hidden and the footer groups collapse.",
  },
  { name: "--bp-phone-up", note: "Everything above phone width." },
  { name: "--bp-sidebar", note: "The two-column row stacks." },
  {
    name: "--bp-tablet",
    note: "Images load a file sized to the screen width instead of the 990px column.",
  },
];

/* Not for a site to read: each only sizes or places the package's own
   parts, and a pattern class already carries it. */
export const INTERNAL_TOKENS: string[] = [
  "--corner-straddle",
  "--label-straddle",
  "--plate-pad",
  "--plate-pad-phone",
  "--corner-size",
  "--icon-box",
  "--label-pad",
  "--field-pad",
  "--control-sm",
  "--tracking-label",
  "--opacity-disabled",
  "--veil-blur",
  "--transition-fade",
  "--shadow-text",
];
