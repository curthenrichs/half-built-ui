# Design record

The decisions behind the @half-built packages that still bind. Most of
them were made while extracting the design system out of the blog
(August and September 2026). This file is kept current: when a decision
changes, change it here in the same commit.

The working rules (boundaries, workflow, releases) are in `CLAUDE.md`.
How to use each package is in its README.

## Who the packages serve

- The consumers are the blog and BEADZ. The portfolio is a cousin, not a
  consumer: it has its own stack, style, and footer.
- Tokens and the config contract are designed for any number of sites,
  because more subdomains are expected.
- Where the blog and BEADZ disagree, the blog wins. BEADZ is a prototype
  that restyles to match.

## What stays in a consumer

These never move into a package:

- The site's layouts and page shells, its sidebar, the one-line
  wrappers that hand `PostLink` and `WhenPublished` the site's
  collection and draft gate, the fluid simulation it plays through the
  path player, the values in its `config.ts`, its prose overrides, and
  its own CSS layer. `PostLink`, `WhenPublished`, and the path player
  itself ship in `@half-built/astro`.
- Everything Henry. If Henry ever entered a package, that package's
  LICENSE would first need the same brand-assets carve-out every other
  repo carries.
- Meta, OG, and JSON-LD tags. Those go in a site-side `Seo` component.
  `Shell` and `TwoColumn` hold structure only, so another site can reuse
  the frame without forking it.
- Rules that depend on a page's context, like hiding Subscribe after a
  post. The layout owns those.

`Subscribe` is in the package because both sites post to the same
Buttondown list. The endpoint and the copy are props.

## Package boundaries

- Package components import nothing from a site: no `astro:content`, no
  site `lib`, no site `config`. Callers pass view-models (typed in
  `components/models.ts`), and links arrive as an `href`, never a slug.
  The exception is `PostLink` and `WhenPublished`, which resolve a slug
  against the collection the caller passes in.
- The package ships no image assets. `CategoryCard`'s image is
  required, and the caller supplies it.
- `@fontsource/roboto-mono` is the one runtime dependency of
  `@half-built/css`, an exception to "no dependencies".
- The palette derivation lives in `@half-built/tooling/palette`
  (2026-11-15), not in the site: a consumer's build derives and
  asserts the same ramp the reference site's editor prints, and the
  editor imports it from the package. It is pure math over culori,
  which is a runtime dependency of tooling for that reason.
- The page TOC lives in the package (`Toc.astro`, `lib/toc.ts`,
  `scripts/toc.ts`, `toc.css`; owner, 2026-11-15). It has two forms
  the consumer places: an inline "Sections" disclosure in normal flow
  under the title or a post's hero, and an open panel for a rail that
  marks the current section. The package never measures the page or
  hides a form; which shows at which width is the consumer's. The
  blog uses the inline form only, at every width; the reference site
  puts the panel in its rail under the Palette knob above the tablet
  break and the inline form under the title below it (owner,
  2026-11-21). Rejected along the way: a floating tab on small
  screens, which covered the column's edge (2026-11-18), and an open
  strip hung in the empty gutter left of the page (2026-11-21). On a
  small screen every pixel is for content, furniture, or a CTA, and
  the TOC's job there is jumping, not "where am I". It never goes in
  the blog's sidebar, which stays in normal flow. It lists one or two
  heading levels, never the full tree. When to show it is the
  consumer's call: the threshold and any per-page override live in
  the consumer.
- Guest authorship is two package pieces and a consumer decision
  (owner, 2026-11-21): `GUEST_BADGE` marks a guest post among the
  house corner badges, and `AuthorBox` credits the author with a name
  link and a short bio from typed props. Who counts as a guest, and
  any intro the site adds, are the consumer's; the package holds no
  author records. The reference site demos both with an invented
  sample author; real authors live only in a consumer.

## Islands

Every client behavior is `mount(root, options?)` returning a handle with
`destroy()`. A mount claims its root with a data attribute, so mounting
twice is a no-op, and a mount releases only a claim it owns. Options
carry the selectors and copy, and default to the current behavior. The
contract lives in `packages/astro/src/scripts/core/island.ts`.

Not built, on purpose:

- A focus-trap utility. Every modal uses native `<dialog>.showModal()`.
- Islands for the parse-time inline scripts (the theme stamp, focus
  mode, the footer's phone collapse). Moving them into islands would
  change when they run.

The image loading state (2026-11-21, settled by mock with the owner):
a static bracket frame on `--band` with a centered `$> Loading...`, the
prompt in `--accent-1-ink` and the rest in `--ink-muted`, the dots
stepping none to three at 0.5s a beat. A shimmer sweep and a breathing
frame were tried and rejected as generic. The island, not the server,
sets `data-loading`, so a no-JS render is a bare image and never a
label stranded over a finished picture. The dots step `visibility` on
three spans rather than animating `content`, which Safari does not
animate, and the hidden dots keep their space so the line never
re-centers. The state waits a 150ms grace period before showing, so a
cache hit (tens of milliseconds) never flashes it, and the label leaves
the DOM after its fade so no finished image keeps hidden text or running
animations. The lightbox shows the label whenever its current item has
not loaded; its swap to the full original stays silent.

The plate modals size against one available space (owner, 2026-11-29).
The lightbox (fixed at 70% of the window width, max 990px, by 66% of
the height, max 740px, from the mockup session), the player, the video,
and plate frame content each carried their own guess of the window,
which capped the view on large screens and, at phone width, could open
content smaller than it was in the page. `buildPlateModal` now measures
the space at open and whenever the dialog's size changes (its own
scrollbar included, which narrows it with no window resize on a
classic-scrollbar desktop) and sets it on the dialog. Consumers that
size content in script follow it through one subscription, `onStage`,
rather than listening to the window themselves. The scrollbar going
never widens the space again, only a window resize does: content that
keeps its shape gets shorter as it narrows, and widening back flipped
the dialog between two widths every frame. The lightbox
fills it less its own controls, plate frame content (the video
included) fills it at its inline shape (shrinking only content larger
than the window allows, rather than scrolling), and the player keeps its square
and its 640px cap inside it. Measured in script rather than written in
container units, which are newer than the browser floor.

## Tokens and CSS

- Components read roles, never primitives. That split is what makes the
  dark theme work.
- Hex values live only in the token files.
- Breakpoints: the three system names (phone, sidebar, tablet) are
  tokens. A media query specific to one component (600, 700, 800, 480,
  481) stays a literal px value, and so do `sizes` attributes. `tablet`
  is kept even though no package CSS uses it yet.
- Focus rings stay a literal 2px. Only border strokes use `var(--stroke)`.
- Plain-English class names stay: `site-*`, `menu-*`, `masthead`,
  `colophon`, `screen-reader-text`.
- `themeStorageKey` has no default. Leaving it out means the theme
  choice isn't remembered.
- The code block has its own light and dark (owner, 2026-12-03, from
  the print review). Dark stays the default; a sun and moon button in
  each code bar flips every block, independent of the site theme, and
  the choice is stored like the theme's under a consumer key
  (`codeThemeStorageKey`, `codeTheme.storageKey`). The light colors are
  the dark block's own family on white (the owner picked them from
  captures over options with cyan or violet), derived from accent 1
  with no palette editor controls. On white, AA leaves colored text a
  narrow range, so keywords, strings and function names step deeper,
  at least 1.0 of contrast apart; the owner saw that keywords and
  strings still read close and accepted it. The code bar's toggle
  wears COPY's style (`.code-tool`), and both toggles share the
  `.mode-toggle` look and one behavior (`core/mode-toggle.ts`).
- Print (owner, 2026-12-03, finding by finding from printed captures).
  The screen never changes: every print rule is in `print.css` inside
  `@media print`, and the site's suite compares every element's
  computed style with and without that layer. Printing is always light
  (the dark theme is screen-only). Controls and navigation are hidden
  (header buttons, footer links, the Toc, the consent banner, floating
  controls via `.print-hidden`); the header and the footer's copyright
  line print; the sidebar prints unless a consumer tags it. Code prints
  in the light code block. Tables fit and wrap at 9pt; `.print-compact`
  takes a marked one to 7pt. A landscape page for wide tables was built
  and dropped: Chrome lays the content out at the first page's width,
  so it gained no room. Small boxes stay whole; headings at a page's
  end and orphaned lines are left as a limit of print. Marks keep their
  color. Links to other sites print their address, same-site links do
  not. Print keeps the phone layout.
- Reduced motion: `base/reset.css` sets `animation: none !important` and
  `transition: none !important` on everything under
  `prefers-reduced-motion: reduce`. That overrides any consumer's own
  handling. A consumer that wants a gentler reduced-motion animation has
  to beat that rule on purpose.
- Prose width is never capped. The stylelint config bans `ch` measures
  everywhere; the other half of the rule (a prose stylesheet's only
  `max-width` is the `100%` image fit) needs selector context that
  stylelint can't see, so each consumer pins it in its own test. See the
  css README.
- Stacking is an engineered system (2026-11-21). Page layers use the
  `--z-*` ladder and carry their rung on the floating box; no ancestor
  may be a lower-rung stacking context; local decoration uses
  `--z-raised` and `--z-raised-top`; consumers add `--z-<name>` rungs
  (49 and 50 are reserved). The link tip tops the ladder at 100, over
  the search flyout (owner, 2026-11-21): it labels exactly what the
  pointer is on, is transient and `pointer-events: none`, so nothing
  should cover it. The tooling preset allows only `auto` or
  `var(--z-*)` for `z-index`, a breaking lint change in 0.19.0. It
  followed a demo bug: the open Palette panel painted under the rail's
  TOC panel because both were `z-index: auto` and DOM order decided,
  after a one-off guard was removed as dead code. The demo's browser
  suite now holds it two ways: named on-top tests for the overlays the
  demo renders (palette panel, mobile menu, popout in both modes, a
  link tip over the popout), and a generic check that no element on a
  page rung sits inside a lower stacking context. That check opens the
  palette panel and the popout at 1440, 1024, and 390 and the mobile
  menu at 390, confirming each opened; the link tip is checked
  statically at the desktop widths and the phone sheet, in the top layer, is skipped. Only
  demoed overlays are covered, so a new one must be demoed to be
  tested. One published-component
  change: `.site-header-wrapper` dropped its `z-index: 1`, since that
  low-rung context capped the mobile menu and search flyout under a
  consumer's fixed panel. See the css README, Stacking.
- Form controls (owner, 2026-11-28: "the UI site is a general tool").
  Every native control has a house look in `patterns.css`, as classes
  that work in any markup: `.choice` and `.choice-set` for radios and
  checkboxes, and the `.field-*` classes for text, number, dropdown,
  text area, file and color, each the joined field's box standing
  alone. `Field.astro` writes the field markup from props and wires the
  label, hint, error and required state; the owner chose classes plus
  the component over either alone. Number spinners stay native, since
  browsers allow hiding them but not restyling them, so they do not
  match the dropdown's chevron. A house stepper (two buttons and a
  script) was offered; the owner left them native (2026-11-28). The
  demo says so. The slider (`.field-range`, `Field type="range"`)
  wears Meter's bar and ticks but is a native range input, not built
  on the Meter component, which is a read-only display (owner,
  2026-11-28). Chromium and Safari have no progress pseudo-element, so
  its fill comes from `--range-fill`, kept by the range-fill island. Anything a
  consumer adds without a class falls back to `accent-color:
  var(--accent-1-ink)` in `base/reset.css`, and selected text is
  `--accent-2` with `--on-accent-2` (owner's pick of the second
  accent). `ConsentSettings` and the demo's palette pickers wear the
  classes; each control is demoed and pinned by the browser suite.
- The browser floor is Chrome and Edge 99, Firefox 98, and Safari 15.4
  on macOS and iOS, with Android Chrome and Firefox at their desktop
  versions (owner, 2026-11-21). It is the `@layer` floor, set one month
  later for Firefox because the modals need `<dialog>`. The owner chose
  it over the old implicit floor (color-mix, Safari 16.2) after 30 days
  of the blog's Cloudflare traffic showed desktop Safari 16.0 and 15.4
  among visitors. Older browsers would need `@layer` transpiled in every
  consumer's build, which is not done. The floor is recorded in
  `@half-built/tooling/browser-floor` and enforced by the stylelint
  preset: the Baseline lint at 2021 with an allowlist the tooling tests
  pin to support data, and `half-built/require-fallback` for
  `color-mix`, the dynamic viewport units, and the `mask` prefix pair.
  A feature value holding `var()` or `env()` goes behind `@supports`,
  never after a plain fallback: the floor engines drop such a value at
  computed time to `unset`, which painted every color-mix tint
  transparent until the floor suite caught it (2026-11-22). The demo
  runs its pages in current Chromium, Firefox, and WebKit
  (`site/test/engines.test.ts`) and in the floor engines themselves
  (`site/floor`, old Playwright releases: Chromium 99, Firefox 98,
  WebKit 15.4). See the tooling README, Browser support floor. The
  floor suite is a kit in `@half-built/tooling` (`test-kit/floor.mjs`,
  2026-12-04) that the demo and the blog both call: their two copies
  had drifted apart, each with fixes the other lacked. It imports only
  Node, because a floor folder installs nothing but the old releases,
  and each site passes in its engines, axe and pages.

## Consent

Owner's design, 2026-11-27, replacing the earlier "no banner,
click-to-load only" rule once the demo really embedded YouTube.

- One site-wide banner asks once, with Essential only and All cookies
  as equal choices, and links to the consumer's cookies page. The
  choice is a versioned record under a consumer-chosen storage key;
  raising the version asks again. Its title, "Half-Built Cookies", is
  the brand default on every half-built-* site (owner, 2026-11-28);
  all other copy comes through props.
- Global Privacy Control counts as Essential only and the banner does
  not ask. The cookies page's settings control can still choose all on
  purpose.
- Nothing loads from Google before consent. Until All cookies, a
  YouTube spot shows a stand-in and links; after it, the thumbnail
  loads, and the youtube-nocookie player loads only on play.
  Withdrawing removes thumbnails and players, and closes a popped-out
  spot.
- Shell's `consentStorageKey` stamps `data-consent-state` before
  first paint, so a returning reader never sees the wrong state flash.
  `consentchange` and the storage event keep the page and other tabs in
  step.
- Stacking: the banner takes `--z-consent: 19`, over page floaters
  and consumer panels and under popouts, menus, tooltips and the
  top-layer modal; `--z-popout` moved from 19 to 20 to make room.
  `--shadow-up` is `--shadow` cast upward for a bottom-docked band.
- `ECOSYSTEM_CACHE_KEY` is exported so a consumer's cookies page can
  list the footer island's local-storage key by name.
- Screen readers (owner, 2026-12-19): NVDA and VoiceOver are both
  supported. They run in `ci.yml` on every push, so a failure holds a
  release like any other job. They began in a nightly workflow that
  gated nothing (2026-11-29). Seven trial runs showed
  NVDA reliable once the flows drove the reader's own cursor, and
  VoiceOver seeming to miss the cookies page's saved line with the page
  right. Later runs (2026-12-02) traced those misses to the test side:
  Guidepup's VoiceOver log adds nothing between commands, so the specs
  now read VoiceOver's last phrase live, and the Quick Note hot corner
  very likely took focus in the banner flow, so the workflow turns hot
  corners off. VoiceOver spoke every save after that, with the site
  unchanged. It stayed experimental until it passed 14 nights in a row
  (2026-12-04 to 2026-12-18, no retries), and the nightly workflow was
  then retired. GitHub can still fail to find a macOS runner, as it did
  once in that window, and Guidepup's setup can fail; re-running the
  failed job clears either.
- The screen-reader harness lives in `@half-built/tooling` (owner,
  2026-12-04: "the nvda and voiceover work could live in
  half-built/tooling that would be on brand"): the phrase helpers, the
  Playwright config, the consent flows and the runner setup, so the
  blog runs the same flows against its own pages without copying them.
  The site runs the kit as a consumer would, so CI proves what
  consumers get. It ships as plain `.mjs` with `.d.mts` types, not
  TypeScript, because Playwright does not transform files under
  `node_modules` and Node refuses to strip types there. Mac CI is
  developed in this public repo, where runner minutes are free, and
  then ported to the private blog.

## Consumers

- Pin the packages at an exact version. Never patch `node_modules` or
  re-fork a package file; fix it here and publish.
- When swapping a shared component in, move every importer at once. Two
  module identities for one island load its script twice.
- Compare production builds when checking parity. The vitest build runs
  in DEV mode, which adds `data-image-component` and reorders styles.

## The ecosystem endpoint

The footer's Ecosystem column is one hosted document,
`https://ecosystem.half-built-robots.com/ecosystem.json`, served from the
`half-built-ecosystem-data` repo (its README has the schema and the edit
loop). Adding a property is one commit there, and no site rebuilds.

The package hardcodes no URL. `mountEcosystem(document, { endpoint,
selfKey, limit?, retryDelaysMs? })` finds the `[data-ecosystem]` list
in `Footer` and:

1. Fetches the document, with a 3-second timeout per attempt. It retries
   up to three times on a network error, a timeout, a 429, or a 5xx,
   with backoff and jitter. A 404 or other 4xx is not retried.
2. Refuses a payload that doesn't parse, isn't `version: 1`, has no
   entries, or has a malformed entry, and falls back to the last good
   copy in localStorage (kept for 24 hours).
3. Refuses any document without an entry for `selfKey`, because a site
   must never render a list that leaves itself out.
4. Sorts its own family first, then the rest, each by `priority` and then
   label, and takes the first `limit` (default 6).
5. Replaces the list with the same three states the component renders:
   itself as plain text, a live property as a link, and an undeployed one
   (null `href`) as plain text.

With no script, a dead endpoint, or a refused payload, the footer keeps
the list the site rendered from its own props.

## Open exceptions

- Two Henry derivatives are drawn locally in the blog: the monochrome
  portfolio glyph in `src/lib/social-icons.ts` and
  `src/assets/henry-placeholder-banner.svg`. Both wait on a monochrome
  form in `henry-mascot`.
- `alt` is optional on `BlogImage`, `GalleryImage`, `MediaText`, and
  `Step` (default `""`). Only `SmartImage` requires it.
- Variant prop names were never unified (`Callout.type`,
  `MediaText.mediaSide`), and `Callout` and `Footer` have no named slots
  beyond `site-info`.
- Some blog-specific sizes still live in package components: `BlogImage`
  caps `narrow` at `min(495px, 100%)`, `Step` uses 200px tracks, and the
  header straddle offsets in `SiteHeader.astro` are literal
  `calc(-30px + ...)`.
- There is no block-rhythm token; `Spacer` fills that gap.
