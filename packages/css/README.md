# @half-built/css

Design tokens, base styles, patterns, and prose CSS for the half-built
design system.

## Contents

- [Usage](#usage): install, import order, island stylesheets, your
  own CSS, the PostCSS setup
- [Breakpoints](#breakpoints)
- [Architecture](#architecture): layers, patterns, base, prose, the
  Toc panel height, the second accent, keyboard focus, native
  controls, themes, tokens and the type scale, stacking, prose width
- [Bottom-docked controls](#bottom-docked-controls)
- [Print](#print): how a page prints, and the two classes for it
- [Theming](#theming): the palette override
- [Version notes](#version-notes)
- [Provenance](#provenance)

## Usage

```sh
npm i @half-built/css
```

Import order matters. In your base layout, load the layer declaration
first, then tokens, then the base entry, then the patterns you use:

```js
import "@half-built/css/layers";
import "@half-built/css/tokens";
import "@half-built/css";
import "@half-built/css/patterns.css";
import "@half-built/css/prose.css";
import "@half-built/css/code.css";
```

The `.` entry is the base layer (reset, shell, link-tip, scroll-top);
it is not the whole system, which is why the explicit order above
exists. `tokens` also loads Roboto Mono (400 and 700) from
`@fontsource/roboto-mono`, a dependency of this package, for
`--font-body`.

### Island stylesheets

The interactive pieces in `@half-built/astro` do not import their own
CSS. Load these from whichever layout or component mounts them, after
the imports above:

| What you mount | Stylesheets |
|---|---|
| `mountLightbox` (`scripts/lightbox`) | `plate-modal.css`, `lightbox.css` |
| `createPathPlayer` (`scripts/path-player`) | `plate-modal.css`, `path-player.css` |
| `mountPlateFrames` (`scripts/plate-frame`) | `plate-modal.css` (the frame itself is in `patterns.css`) |
| `YouTubeEmbed` with its script (`scripts/youtube-embed`), which pops out through the plate frame | `plate-modal.css` |
| `Popout` with `mountPopouts` (`scripts/popout`) | `popout.css` |
| `Toc`, either form, and `mountToc` (`scripts/toc`) | `toc.css` |
| Highlighted code and the code island (`scripts/code-island`) | `code.css`, inside a `.prose` wrapper |
| The link tip and scroll-to-top button (`scripts/link-tip`, `scripts/scroll-top`) | none: they are in the base entry, and the link tip wraps with `.wrap-anywhere` from `patterns.css` |

The three plate-modal files can load in any order; see Layers below.

### Your own CSS

Put a site's own rules in the `site` layer, which `layers.css` already
declares last of all, so it outranks every package layer:

```css
@layer site {
  :root {
    --toc-panel-max-height: none;
  }

  .my-banner {
    border: var(--stroke) solid var(--rule);
  }
}
```

Unlayered CSS (an Astro component's scoped `<style>`) outranks every
layer, `site` included.

### PostCSS for the breakpoints

The breakpoints are `@custom-media` rules, which no browser parses
yet, so your build compiles them away. Install the two plugins:

```sh
npm i -D postcss-custom-media @csstools/postcss-global-data
```

Then feed the breakpoints file to every stylesheet the build
processes, including scoped component styles. This is the reference
site's own `postcss.config.mjs`; Vite and Astro pick it up from the
project root:

```js
// postcss.config.mjs
import postcssGlobalData from "@csstools/postcss-global-data";
import postcssCustomMedia from "postcss-custom-media";
import { fileURLToPath } from "node:url";

const breakpoints = fileURLToPath(
  import.meta.resolve("@half-built/css/tokens/breakpoints.css"),
);

export default {
  plugins: [postcssGlobalData({ files: [breakpoints] }), postcssCustomMedia()],
};
```

`postcss-global-data` makes the definitions visible to each file
without emitting them, and `postcss-custom-media` then rewrites
`@media (--bp-phone)` into the plain query. Without this, any rule
inside a breakpoint query never applies.

## Breakpoints

Defined once, in `tokens/breakpoints.css` (export
`@half-built/css/tokens/breakpoints.css`):

| Name | Query | What changes there |
|---|---|---|
| `--bp-phone` | `(max-width: 768px)` | The header's top band retires and the footer groups collapse; the popout opens as a sheet. |
| `--bp-phone-up` | `(min-width: 769px)` | Everything above phone width (the path player's wide panel). |
| `--bp-sidebar` | `(max-width: 991px)` | The two-column row stacks and `.sidebar` goes full width. |
| `--bp-tablet` | `(max-width: 1024px)` | The wide-image step. |

Use them in your own CSS as `@media (--bp-phone) { ... }`. A
component's own intrinsic query (a gallery's 480px, a step's 800px)
stays a literal in that component on purpose.

## Architecture

### Layers

`layers.css` declares the cascade once: `@layer tokens, base, patterns,
components, components.plate, components.lightbox, components.player,
print, site;`. Later layers win, and a consumer's unlayered styles (an Astro
component's own scoped `<style>` block, for instance) always win over
every layer, since unlayered rules outrank all layered ones. `site` is
the extension point: a consumer's own layer, declared last, for local
overrides.

| Layer | File | Owns |
|---|---|---|
| tokens | `tokens.css`, importing `tokens/primitives.css`, `tokens/theme-light.css`, `tokens/theme-dark.css` | Custom properties only |
| base | `global.css`, importing `base/reset.css`, `base/shell.css`, `base/link-tip.css`, `base/scroll-top.css` | Element defaults, a11y utilities, the page shell, and the two chrome pieces that pair CSS with a script |
| patterns | `patterns.css` | The visual grammar (below) |
| components | `prose.css`, `code.css`, `popout.css`, `toc.css`, plus each modal island's own sublayer | Layout and behavior unique to one component or content domain |
| print | `print.css`, imported by `global.css` | How a page prints, all inside `@media print` (see [Print](#print)) |

The plate-modal family sits in three sublayers of `components`:
`components.plate, components.lightbox, components.player`, in that
order. `plate-modal.css` holds the shared chrome; `lightbox.css` and
`path-player.css` override it by sublayer order, so the three files
can be imported in whichever order a consumer needs. Unsublayered
`components` rules (prose, code, the popout, the TOC) rank above all three
sublayers, which is fine since they never target modal elements.

Every plate modal sizes its content against one available space.
`buildPlateModal` in `@half-built/astro` measures it when the modal
opens and whenever the dialog's size changes while it is open (a window
resize, or the dialog's own scrollbar arriving), and sets four lengths on
the dialog: `--pm-plate-w` and `--pm-plate-h` (the plate's largest
outer box, the window less the gutter and the zone's padding) and
`--pm-stage-w` and `--pm-stage-h` (its largest content box, less the
plate's padding and border too). The gutter is 2% of each window
dimension, kept clear between the modal's frame and the window's
edges. The lightbox's viewbox fills that space less its arrows,
caption, and thumb strip; the player's square fits inside it; content a
plate frame moves in fills it at the shape it had in the page. A
consumer sizing its own modal content reads the same four lengths
rather than writing `vw` or `vh`.

### Patterns

Each pattern is defined exactly once, in `patterns.css`. A component
applies the class and adds only its own contextual offsets and margins
in scoped styles.

- `.press-box`: a bordered light box that inverts to ink while held.
  `.press-box-shaded` is the same box on a ground of ink at 20% over
  the surface. `.press-box-accent` wears an accent's combination
  instead (accent line, accent ink, a 6% tint of the accent as the
  ground), filling solid while held; knobs `--press-accent`,
  `--press-accent-ink`, `--press-on-accent` are set by
  `.press-box-accent-1` (the first brand family) and
  `.press-box-accent-2` (the second). `Button.astro` renders all of it
  as `variant="plain" | "shaded" | "accent-1" | "accent-2"` with
  `size="md" | "lg"`.
- `.status-line`: the bold line a form writes its outcome into, a
  `role="status"` live region (`Subscribe`, `ConsentSettings`). It stays
  rendered while empty, with only its margin collapsed, because a live
  region hidden with `display: none` is not in the accessibility tree
  when its text arrives and screen readers skip the announcement. Never
  hide a live region with `display: none` or `hidden`.
- `.press-box-md` and `.press-box-lg`: the button sizes. Medium is
  uppercase bold small type at 7px by 15px, the house button; large is
  bold, larger (`--font-size-md`) and tracked at 10px by 24px. `Button`
  renders them from its `size` prop, and `ConsentBanner`'s buttons wear
  the medium size.
- `.button-row` (with the `.button-row-center` modifier): a wrapping
  flex row with a 10px gap for buttons shown side by side.
- `.caption`: a small quiet line (`xs`, opacity 0.75) under images,
  beside media text, or after quotes. Alignment and spacing stay local.
- `.micro-label`: `xs`, bold, tracked 0.08em, for small plate and status
  labels. Case is the caller's.
- `.draft-stamp`: an overlay in the accent color for marking
  unpublished content on a card or hero; size and stacking stay local.
- `.chip`: a filled label in ink with the surface's inverse text.
  `CornerBadges.astro` pins chips to an image's lower-right corner; the
  component owns that placement, the parent only supplies
  `position: relative`.
- `.rule-box`: a plain bordered box at frame padding (`Group.astro`;
  `Callout.astro`'s box under its own tint and label).
- `.mark-accent-2`: a `<mark>` highlighted in the second accent. A plain
  `<mark>` is solid in the first accent with no class (`base/reset.css`).
- `.summary-plain`: a `<summary>` without the browser's disclosure
  marker, for one that draws its own (the inline `Toc`, `Footer`'s
  collapsible groups).
- `.disclosure-box`: the boxed +/- a `.summary-plain` draws instead,
  flipped by its `<details>` (`Footer`'s collapsible groups, `LinkList`'s
  groups). Placing the box is the component's job.
- `.list-plain`: a `<ul>` or `<ol>` without markers, indent, or margin,
  for a list that lays out its own items (`SiteHeader`, `Footer`, `Toc`,
  `PostCard`, `LinkListWidget`, `Walkthrough`). Add `role="list"` too:
  Safari with VoiceOver stops announcing a list that has no markers,
  except inside a `<nav>`. Inside `.prose` the prose list rules leave it
  alone.
- `.mode-toggle`: the sun and moon box that flips a two-mode choice
  (`ThemeToggle` for the site theme, the code bar's toggle for the code
  box). Its `.mode-toggle-moon` and `.mode-toggle-sun` spans keep their
  `currentColor` stroke and take a fill, the moon in the second accent
  and the sun's disc in the first. Which glyph shows is each toggle's
  own rule: it shows its current mode.
- `.wrap-anywhere`: a long unbroken word (a handle, a URL, a big
  number) breaks at the box's edge instead of widening it, with the
  fallback the oldest supported WebKit needs (`AuthorBox`, `PostCard`'s
  author, `StatLedger` values, the link tip). Wear it rather than
  writing `overflow-wrap: anywhere`.
- `.tint-overlay`: a positioned `::before` filling the element with
  `--tint-color` (default `--ink`) at `--tint-opacity` (default 0.1).
  `Callout.astro` sets its own tint color instead of reimplementing the
  pseudo-element.
- `.bracket-frame`: 2px top and bottom rules with 2px edge verticals
  fading through the middle, the layout's signature enclosure.
- `.img-frame` (with `.img-loading`, `.img-loading-row`,
  `.img-loading-prompt`, `.img-loading-dots`): the image loading state. `SmartImage` wraps its
  image in `.img-frame`; while the frame carries `data-loading` (set by
  `@half-built/astro`'s `scripts/image-loading`, never by the server) it
  draws the bracket frame on `--band`, holds the image transparent, and
  shows the centered `$> Loading...` label. A frame too narrow for the
  whole label (an icon-sized image, or a small one at 200% text) shows
  no label; `.img-loading` is a size container for that check, so
  engines without container queries keep the label. Any `[data-loading]` parent
  shows an `.img-loading` child, which is how the lightbox viewbox reuses
  the label.
- `.boxed-label`: a bordered 2px label box on the page background,
  meant to straddle a frame rule.
- `.boxed-label-straddle`: places a `.boxed-label` centered on its
  box's top rule, inset 20px from the left, in the xs bold uppercase
  label type (EditorNote, Callout, AuthorBox). The box needs
  `position: relative` and a top border of `var(--stroke)`, the
  width the centering assumes. Add `.boxed-label-straddle-compact` for
  a narrow box: a 10px inset and tighter padding (the Toc panel). The
  placement sits in the patterns layer, so a components or site rule
  that sets the label's padding or type wins over it. Other straddles
  (the header's date box, plate labels) keep their own offsets.
- `.icon-box`: a 30x30 bordered 2px interactive square (icon buttons, a
  search magnifier).
- `.field-join` (with `.field-join-input` and `.field-join-button`): a
  text entry and its action button fused into one 2px-bordered box,
  with square inset focus rings so an outside ring cannot cut across
  the fused geometry. The button carries `.press-box.press-box-shaded`.
  Color knobs `--field-ink`, `--field-text`, `--field-well`,
  `--field-ring` default to the theme's own ink and surface;
  `Subscribe.astro` sets them from its `--panel-*` roles instead.
  `--field-ring` is the input's click highlight only: with the root
  stamped `data-focus="keyboard"` (`scripts/focus-mode.ts`) the input
  rings in `--focus-ring` instead, so no component ever overrides the
  keyboard ring.
- `.choice` (with `.choice-set`): the house radio and checkbox. A
  label with `.choice` wraps its input and draws it as an ink ring at
  `--stroke` with an `--accent-1-ink` mark when checked: round with a
  dot for a radio, square with a check for a checkbox. A disabled
  input drops to half opacity. `.choice-set` is the bordered fieldset
  that groups them, its legend bold. Forced colors get the system
  control back. `ConsentSettings.astro` wears both.

  ```html
  <fieldset class="choice-set">
    <legend>Pick one</legend>
    <label class="choice"><input type="radio" name="n" value="a" /> A</label>
    <label class="choice"><input type="checkbox" value="b" /> B</label>
  </fieldset>
  ```

- Fields: `.field-input` (text, email, number, search, url, tel,
  password), `.field-select`, `.field-textarea`, `.field-file` and
  `.field-color`. Each is the joined field's box standing alone:
  square, an ink rule at `--stroke`, the `--well` ground, small body
  type, and the site's keyboard ring. The dropdown's chevron is two
  gradient triangles in `--ink`, so it follows the theme; forced colors
  get the system dropdown back. The file picker's button is a press
  box. The color picker is a flat swatch inside the ink rule. A
  control with `aria-invalid="true"` takes `--error-ink` on its rule,
  and a disabled one drops to half opacity. Number spinners stay
  native, themed by `color-scheme`; browsers allow hiding them but not
  restyling them, so they do not match the dropdown's chevron. `.field` stacks a `.field-label`
  (bold), an optional `.field-hint` (muted, small), the control, and a
  `.field-error` line (`--error-ink`, small, bold). `Field.astro` in
  `@half-built/astro` writes this markup with the ARIA wiring.

  ```html
  <div class="field">
    <label class="field-label" for="email">Email</label>
    <span class="field-hint" id="email-hint">Used only for replies.</span>
    <input class="field-input" id="email" name="email" type="email"
      aria-describedby="email-hint" />
  </div>
  ```

- `.field-range` (with `.field-range-segmented`): the slider, drawn as
  Meter's bar on the range input itself (the `--band` ground, an ink
  rule at `--stroke`, square ends) with `--accent-1-ink` filled to the
  value and a square press-box knob. The fill is a background sized by
  `--range-fill`, which `mountRangeFill` in `@half-built/astro` keeps
  at the value's share; Firefox also paints it natively. Add
  `.field-range-segmented` and `--range-segments` (default 10) for
  Meter's ticks over the fill. Forced colors get the system slider
  back. The ticks follow the knob's travel, half a knob in from each
  end, so each sits at a stop, and none is drawn against the bar's
  end.
- `.scale` (with `.scale-knob`): labels under a Meter or a slider. Each
  `span` sits at `--scale-at`, a fraction of the bar from 0 to 1;
  `data-edge="start"` and `data-edge="end"` make the end labels hug the
  bar's edges. `.scale-knob` insets the middle labels by half the
  slider's knob so they sit under its stops. `Meter.astro` and
  `Field.astro` render it from their `tickLabels`, `minLabel` and
  `maxLabel` props.

- `.plate-frame` (with `.plate-frame-plate` and `.plate-frame-corner`):
  the plate modal's frame inline. The outer box takes the modal zone's
  padding and paints the four `--accent-1` corner strokes
  (`--corner-size`) from its own background, so the markup carries no corner elements. The plate
  inside wears the modal plate's `--surface` and `--shadow`; compose
  `.bracket-frame` on it for the modal's rules. An `.icon-box` with
  `.plate-frame-corner` straddles the plate's top-right corner where
  the modal's close box sits. At phone width the corners drop and the
  box moves inside the plate, as in the modal. Frame and modal read the
  same tokens (`--plate-pad`, `--corner-size`, `--corner-straddle`).
  An `img`, `svg`, `video`, or `canvas` directly in
  `[data-plate-frame-content]` fills the content's width at its own
  shape, inline and in the modal, so the consumer writes no sizing. In
  the modal the content fills the available space (above) at the shape
  it had in the page. Content that fit the window inline is never
  smaller there; content larger than the window allows shrinks to fit.
  The
  corner box opens the full
  view through `mountPlateFrames` in `@half-built/astro`, which
  moves the frame's `[data-plate-frame-content]` element into the plate
  modal and sets `.is-popped` on the frame (hiding its corner box) until
  the modal closes.

  ```html
  <div class="plate-frame">
    <div class="plate-frame-plate bracket-frame">
      <button
        type="button"
        class="icon-box plate-frame-corner"
        aria-label="Enlarge"
      >
        <!-- icon -->
      </button>
      <div data-plate-frame-content><!-- content --></div>
    </div>
  </div>
  ```

  Inside a `Gallery` a plate frame is a tile (no corners, the plate's
  full rule without the bracket frame's padding or sides, no shadow,
  the corner box tucked inside); `Gallery.astro` owns that rule.
  `PlateFrame.astro` in
  `@half-built/astro` renders the whole frame; prefer it to writing the
  classes by hand.
- Modal chrome inherits rather than copies: the plate's arrows,
  transport, and close box are `.icon-box`; its labels are
  `.boxed-label`; the image lightbox composes `.bracket-frame`,
  `.boxed-label`, and `.icon-box`, with only modal-specific offsets and
  two color tokens (`--veil`, `--mat-line`) living in the theme files.
- `.back-link`: the return-to-parent link under a post or page,
  written as `<nav class="back-link"><a href="...">...</a></nav>`. A
  20px top margin, `sm` type, and the link in `--ink`.
- Hard rules are not a class: they are `--rule` borders at `--stroke`
  widths applied directly, with `--hairline` for faint dividers.

### Base

The `.` entry (`global.css`) carries the page shell and two
accessibility utilities. `Shell.astro` and `TwoColumn.astro` in
`@half-built/astro` write this markup; a consumer that builds its own
layout uses the same classes.

| Class | File | What it does |
|---|---|---|
| `.site` | `base/shell.css` | The page frame: a flex column at least the viewport tall, so a short page keeps the footer at the bottom. |
| `.primary-site-content` | `base/shell.css` | The content region inside `.site`; it absorbs the slack (`flex: 1 0 auto`). |
| `.shell` | `base/shell.css` | The page column: `max-width: var(--shell-max)`, centered, with `--shell-pad` gutters. The only width authority on the page. |
| `.site-content` | `base/shell.css` | Clears the header: a top margin of `--header-clear`. Shell puts it on the same element as `.shell`. |
| `.two-column` | `base/shell.css` | A wrapping flex row with a `--column-gap` gap: the main column and a sidebar. |
| `.site-main` | `base/shell.css` | The main column in a `.two-column` row: takes the remaining width and may shrink below its content (long code lines). |
| `.sidebar` | `base/shell.css` | The side column: 30% less half the gap, in normal flow (not sticky). Full width at `--bp-sidebar`. |
| `.skip-link` | `base/reset.css` | Off screen until focused, then a bordered box at the top left, on `--z-skip-link`. |
| `.screen-reader-text` | `base/reset.css` | Hidden off screen but read by assistive tech. |

```html
<div class="site">
  <a class="skip-link screen-reader-text" href="#primary-content">Skip to content</a>
  <!-- header -->
  <div id="primary-content" class="primary-site-content">
    <div class="site-content shell">
      <div class="two-column">
        <main class="site-main">...</main>
        <aside class="sidebar">...</aside>
      </div>
    </div>
  </div>
  <!-- footer -->
</div>
```

There is no `.sr-only`, on purpose. remark-gfm marks the Markdown
footnotes heading `sr-only`, expecting the stylesheet to hide it; this
system keeps that heading visible, so it defines no rule by that name.
Do not add one or alias it to `.screen-reader-text`; use
`.screen-reader-text` for anything you mean to hide.

`base/reset.css` also sets the element defaults: `box-sizing:
border-box` everywhere, smooth scrolling, the body in `--font-body` at
1rem on `--surface`, long words that break rather than overflow, a 320px minimum page width (below it the page
scrolls sideways as one piece rather than clipping), links in `--ink`,
thin scrollbars on boxes that scroll inside the page (`--ink-muted` on
`--band`, code blocks in their own colors; the page's scrollbar and a
dialog's stay native), the focus ring and native-control rules described
below, and a
reduced-motion rule that turns off all animation and transition.

### Prose

`prose.css` styles rendered content (Markdown or MDX output) inside a
`.prose` wrapper. Nothing in it applies outside that class.

```html
<article class="prose">
  <h2>Heading</h2>
  <p>Paragraph...</p>
</article>
```

- Rhythm: paragraphs end in a 1.5em margin; h2, h3, and h4 sit on the
  type scale (`md`, `base`, and an uppercase `sm`).
- Lists: markers outside the text, wrapped lines aligned under it;
  nested unordered lists step disc, circle, square, and nested ordered
  lists decimal, lower-alpha, lower-roman.
- Blockquotes: a boxed `--band` ground with a `--hairline` border at
  full column width. A `.quote-attribution` line placed last in the
  quote (the `Quote` component writes it, with `.caption`) pulls the
  element before it close, where the browser supports `:has()`.
- `hr`: a `--stroke` rule.
- Tables: a boxed ledger, full width, `sm` type, uppercase `xs` heads
  on `--band`. Wrap a table that may outgrow the column in
  `<div class="table-scroll">`, which scrolls sideways instead of
  widening the page (`Palette` in `@half-built/astro` uses it).
- Images: `max-width: 100%`, `height: auto`, and the signature
  `--stroke` outline on every content image by default.

`code.css` styles Shiki output and the code island inside the same
wrapper: `.prose pre.astro-code` is the code block, `.prose
:not(pre) > code` inline code, and `.code-island-bar` the label bar
that `scripts/code-island` adds above each block. The bar's buttons,
COPY and the sun and moon toggle, share `.code-tool` (a 1px box in the
bar's ink) inside `.code-island-tools`. The block's colors are the
`--code-*` roles; the `@half-built/astro/shiki/code-vars` transformer
rewrites Shiki's baked hex to those roles, so a palette override
reaches highlighted code.

The code block is dark by default and light by the reader's choice,
independent of the site theme. While `data-code-theme="light"` is on
`<html>`, `code.css` points every `--code-*` role and the bar's ink at
the light set, `--code-light-*`, defined the same in both themes: a
white ground, the dark block's ground as its text and its text as its
line, keywords in `--brand-1-700`, strings in `--brand-1-vivid-ink`,
function names in `--brand-1-800`, and comments in
`--code-light-comment`. Keywords, strings and function names step
deeper on white, at least 1.0 of contrast apart. `Shell`'s
`codeThemeStorageKey` stamps a stored choice before paint, and the code
bar's toggle (`mountCodeIslands`, `codeTheme`) flips every block at
once. Highlighted code follows only through the code-vars transformer.

### Toc panel height

`toc.css` caps the panel form's list at `--toc-panel-max-height`,
default the viewport less 6rem (`calc(100dvh - 6rem)` where `dvh` is
supported, `100vh` otherwise). The list scrolls inside the panel, so
the panel's label is never clipped. A site whose panel is not sticky,
or that sizes it some other way, sets the knob in its `site` layer:
`--toc-panel-max-height: none` removes the cap.

### The second accent

`--accent-2` and `--accent-2-ink` (the second brand family: `--brand-2-500`
and `--brand-2-700` by default) are the first accent's complement,
chosen so their contrast profile matches it on both grounds: the bright
value is a line or fill, the dark one is text on the light ground.
`.press-box-accent-2` is the only pattern that reaches for it directly;
the chart token `--track-y` draws on the same family independently
(`--track-z` is a separate fixed violet primitive, not part of either
brand family). It is a reserved second voice for a consumer that needs
one, such as a success state or a second data series, not a link color
and not a second brand identity.

### Keyboard focus

One rule, in `base/reset.css`: `:focus-visible` draws a 2px outline in
`--focus-ring`, held 2px off the element. It is `:focus-visible`, never
`:focus`, so a mouse click leaves nothing behind, and it is deliberately
not the hover look, so focus never reads as hover. Components keep
their own hover treatments and set no focus color of their own. The
documented exceptions are the joined field's inset rings
(`.field-join-input:focus-visible`, `.field-join-button:focus-visible`),
since an outside ring would cut across the fused box, and offset-only
adjustments where a container's overflow would otherwise clip an
outside ring (`PostCard.astro`).

### Native controls and selection

Two more rules in `base/reset.css` cover what no class reaches. The
root sets `accent-color: var(--accent-1-ink)`, so a native control a
consumer adds without a house class (a stray checkbox, a progress
bar) is the first accent's ink, not browser blue; the `.choice` and
`.field-*` patterns draw their own and ignore it. `::selection` is
`--accent-2` with `--on-accent-2` text, the pair already tuned for
text on that fill. Both read tokens, so a palette override carries
through, and older browsers keep their own colors.

### Themes

Light is the plain `:root` in `tokens/theme-light.css`; dark is
`tokens/theme-dark.css` on `:root[data-theme="dark"]`. No stylesheet
reads `prefers-color-scheme`: the astro package's `Shell.astro` stamps
the attribute inline in the head at first paint, from a stored choice
or, with nothing stored, the OS preference, so there is no flash of
the wrong theme; `ThemeToggle.astro` and `scripts/theme-toggle.ts` flip
it afterward and remember the choice under a storage key the consumer
supplies.

The panel roles (`--panel-bg`, `--panel-ink`, `--panel-rule`,
`--panel-error`, `--panel-ring`) invert with the theme so a panel's
action button stays the brightest element in it in both themes;
`Subscribe.astro` is the package's own consumer of them.

### Tokens

`tokens.css` is the entry point (the `@half-built/css/tokens` export);
its values live under `tokens/`:

- `primitives.css`: theme-independent values of two kinds.
  - Color primitives: the neutrals, the warm and neutral darks, the
    brand ramps (`--brand-1-*`, `--brand-2-*`), and the fixed system
    colors (`--red-*`, `--violet-*`, `--umber-500`). Nothing outside
    `tokens/` reads one; components read colors only through the roles
    below. The brand stops are overridden through Theming below, never
    read directly.
  - Structural primitives. The public ones, which consumers read
    directly: the strokes (`--stroke-2`, `--stroke-3`;
    most rules read the `--stroke` role, which picks one), spacing
    (`--frame-pad`, `--column-gap`), the shell metrics (`--shell-max`,
    `--shell-pad`, `--header-clear`), `--dock-bottom`, the floating
    corner control (`--floater-size`, `--floater-bottom`,
    `--floater-side`), `--hairline-width`, `--shadow` and
    its upward twin `--shadow-up`, the z ladder (`--z-*`, see
    Stacking), `--transition` (`all 0.1s ease`, the house hover
    motion), `--transition-dock`, `--font-body` (Roboto Mono, then
    `ui-monospace`, then `monospace`), and the fluid type scale below.
    The rest are internal: they size or place the package's own parts,
    and a pattern class already carries each one, so wear the class
    instead.
- `theme-light.css`: the roles on `:root`, the only color names a
  component reads: `--surface`, `--ink`, `--rule`, `--on-ink`, `--ink-muted`,
  `--band`, `--hairline`, `--divider-faint`, `--well`, `--accent-1`,
  `--accent-1-ink`, `--accent-2`, `--accent-2-ink`, `--on-accent-1`,
  `--on-accent-2`, `--error-ink`, `--code-bg/fg/line`, the
  `--code-token-*` roles, `--veil`, `--mat-line`, `--track-x/y/z`, the
  `--panel-*` roles, `--focus-ring`, `--stroke`, and
  `--stroke-heavy`.
- `theme-dark.css`: the same roles on `:root[data-theme="dark"]`,
  opt-in by attribute.

Ink and rule are separate roles even though the shipped theme gives
them one value each: text and fills read `--ink`; borders, outlines,
and the bracket frame's gradient stops read `--rule`. A theme override
can differ them without touching a component.

The type scale is fluid: each step is a `clamp()` that grows with the
viewport between a floor and a ceiling.

| Token | Floor | Ceiling | Where the packages use it |
|---|---|---|---|
| `--font-size-xs` | 0.7rem | 0.79rem | Captions, chips, micro labels, table heads |
| `--font-size-sm` | 0.8rem | 0.89rem | Fields, prose tables, code, the back link |
| `--font-size-base` | 1rem | 1.19rem | Prose h3, widget and panel titles |
| `--font-size-md` | 1.25rem | 1.58rem | Prose h2, large buttons, the modals' arrow and transport glyphs |
| `--font-size-lg` | 1.56rem | 2.11rem | Stat ledger values |
| `--font-size-xl` | 1.95rem | 2.81rem | The header's site title, post card titles |
| `--font-size-xxl` | 2.44rem | 3.75rem | Unused by the packages; a consumer's display type |

Body copy is a fixed `1rem` on `body` (`base/reset.css`), not a scale
step.

Hex values live under `tokens/` only; everywhere else uses
`var(--...)`. The stylelint preset in `@half-built/tooling` enforces
it with `color-no-hex`, waived only for files named `tokens.css` or
inside a `tokens/` directory, so a consumer's own token files follow
the same convention.

### Stacking

Two kinds of stacking, two kinds of token. Every `z-index` in the
packages, the demo, and any consumer using the tooling preset is
`auto` or a `var(--z-*)` token. No raw numbers.

**Page layers** are the things that float over the page: popups,
flyouts, menus, panels, tooltips, fixed controls. They use the ladder
in `tokens/primitives.css`:

| Token               | Value | What sits there                                    |
| ------------------- | ----- | -------------------------------------------------- |
| `--z-skip-link`     | 10    | the skip link                                      |
| `--z-scroll-top`    | 17    | the scroll-to-top button                           |
| `--z-panel`         | 18    | a consumer's fixed or sticky control panel         |
| `--z-consent`       | 19    | the consent banner (`ConsentBanner` in @half-built/astro) |
| `--z-popout`        | 20    | the popout's anchored box                          |
| (49, 50)            |       | two rungs reserved for a consumer's own floating elements |
| `--z-search-flyout` | 99    | the header's search flyout and mobile menu         |
| `--z-tooltip`       | 100   | link tips                                          |

The link tip tops the ladder. It labels exactly what the pointer is
on, it is transient, and it is `pointer-events: none`, so it never
blocks anything and nothing should ever cover it, the open menu and
the search flyout included.

The overlay rule: a layer's z-index lives on the box that floats, or
on the element that makes its stacking context, and nowhere in
between.

1. Anything that opens over the page carries its rung itself. DOM
   order never decides who is on top.
2. No ancestor between an overlay and the root may create a stacking
   context with a lower rung than the overlay's. An ancestor that must
   be a context carries the overlay's rung (a sticky rail holding a
   control panel carries `--z-panel` for everything inside it), and the overlay then
   carries the same rung inside it to beat its positioned siblings.
3. Elements opened with `showModal()` (the plate modal, the popout's
   phone sheet) live in the browser's top layer and are outside the
   ladder. The popout's anchored box above phone width opens with
   `show()`, so it is on the ladder at `--z-popout`.

Rule 2 is why `.site-header-wrapper` no longer sets a z-index: it was
a context at a low rung around the mobile menu and the search flyout,
which capped both under a consumer's fixed panel.

**Local layers** are a decoration lifted over its own component's
frame or image: straddling labels, corner close boxes, chips over a
thumbnail, the draft stamp. Two tokens cover them:

- `--z-raised: 1`, one step over the component's own positioned parts.
- `--z-raised-top: 2`, over a raised part (the PostCard draft stamp
  over its chips).

Both sit below every page rung. Most of them compete only inside
their own component, but some sit in the root stacking context (the
PostCard chips and draft stamp, the Step chip), where they can meet a
page layer. There they always lose to it, and this package's tests
hold that order: `--z-raised` < `--z-raised-top` < `--z-skip-link` <
`--z-scroll-top` < `--z-panel` < `--z-consent` < `--z-popout` < `--z-search-flyout` <
`--z-tooltip`.

**Extending it.** A consumer adds its own rungs by defining
`--z-<name>` custom properties in its own tokens, placed relative to
the package ladder (for example `--z-chat-widget: 49`). Pick a value between
the rungs the layer must sit between; the reserved 49 and 50 rungs are for this: two consumer rungs above the popout (20) and below the search flyout (99). The lint rule accepts any `var(--z-*)`, so a consumer's rungs
pass with no config. Anything else fails the rule, including `inherit`, `initial`, `unset`, `0`, bare numbers, and negatives. A new layer gets a name, never a `calc()`.

**Enforcement.** The tooling preset's stylelint config allows only
`auto` and `var(--z-[a-z0-9-]+)` for `z-index`, and this package's
tests pin the same ban independently for its own sources. The property
name matches in any case, so `Z-INDEX: 3` fails too. The rule is not
autofixable: a raw value moves by hand to `--z-raised` or
`--z-raised-top`, or to a `--z-<name>` rung of your own.

The repository's demo site checks these rules in a browser: each
overlay it renders is asserted topmost where it covers something, and
no element at or over `--z-skip-link` may sit inside a stacking
context with a lower z-index than its own. An overlay the demo does
not render, the search flyout included, is not covered by that check.

### Prose width

Prose width is never capped: no `max-width` and no `ch` measure on
prose. The layout's column is the only width authority. The stylelint
preset in `@half-built/tooling` bans a `ch` value on `width`,
`min-width`, and `max-width` everywhere, since it has no use there
except capping prose.
The other half of the rule, that a prose stylesheet's only `max-width`
is the `max-width: 100%` image fit, depends on which selectors are
prose, and stylelint can't see that. So each consumer pins it in its
own test: read the prose stylesheet and assert its `max-width`
declarations are exactly `["max-width: 100%;"]`. Sizing a non-prose
element (a data table, an image, a floating box) to its content is a
different thing and is fine.

## Bottom-docked controls

`--dock-bottom` (in `tokens/primitives.css`, default `0px`) is the
room a viewport-fixed bottom component occupies. A site that pins a
control cluster to the bottom corner sets it to the cluster's height
plus its inset and a line of air, in the same media block that pins
the cluster; the astro package's `Footer` reserves that much below its
last link so the page scrolls on far enough to clear the cluster.

`--consent-h` is the consent banner's live height (set on `<html>` by
the astro package's banner island, `0px` once it is gone). The banner
is sticky after the footer, so it brings its own room and never adds
to `--dock-bottom`. What it does need is for floating controls to sit
above it: `a.scroll-top` adds it to its offset and `html` uses it as
`scroll-padding-bottom`, and a consumer's own bottom-docked control
does the same, `bottom: calc(<its offset> + var(--consent-h, 0px))`.

## Print

`print.css` holds every print rule, inside `@media print`, so nothing
about the screen changes. Its `print` layer sits after the package's
components and before a consumer's `site` layer: it outranks the
package's screen styles, and a consumer can still override it. The
rules that hide things carry `!important`, since Astro's scoped
component styles are unlayered and would otherwise win.

When a page prints:

- It is always light: the dark theme applies on screen only.
- Controls are hidden: the scroll-to-top button, the consent banner,
  the header's theme toggle, menu button and search, and the code bar's
  COPY and theme toggle. So is navigation: the `Toc` in either form and
  the footer's link groups. The footer keeps its copyright line.
- Code prints in the light code block.
- A wide table drops its scroll box, fits the page, wraps its cells
  (even ones the screen keeps on one line) and steps down to 9pt.
- Small boxes (code blocks, figures, quotes, tables' rows, `.rule-box`,
  the author box, `MediaText`, plate frames and gallery tiles) move to
  the next page whole rather than split.
- Chips, the draft stamp and meter fills keep their color with
  background graphics off (`print-color-adjust: exact`).
- A link to another site prints its address after its text. Mount
  `scripts/print-links` from `@half-built/astro` and the address is
  trimmed to the domain and path, and links whose text already is their
  address print none; without it, the full `href` prints. Same-site
  links print none.

Two classes are for a consumer's own markup:

- `.print-hidden`: anything that should not print, such as a floating
  control of your own or a sidebar you do not want on paper. A sidebar
  prints by default.
- `.print-compact`: on a table, or the `.table-scroll` box around it,
  for one too wide to read at 9pt; it prints at 7pt.

Print keeps the phone layout: paper is about 720px wide, under the
phone breakpoint, and one column suits it. Headings at a page's end
and single lines at a page's top or bottom are left to the browser.

## Theming

A palette override is fifteen custom properties: the two brand
families and the code block's chrome, dark and light. Set them on `:root` in your
`site` layer and every role that reads them follows, in both themes.

| Variable | Default | What reads it |
|---|---|---|
| `--brand-1-300` | `#ffd18a` | Code function names (`--code-token-function`). |
| `--brand-1-500` | `#ffaa3c` | Base: `--accent-1` lines and fills, dark-theme accent text, code keywords, the subscribe panel. |
| `--brand-1-vivid` | `#e07c14` | Code strings (`--code-token-string`). |
| `--brand-1-600` | `#d1820f` | Light-theme `--track-x` (a chart line). |
| `--brand-1-700` | `#995a00` | Light-theme `--accent-1-ink` (accent text on paper and its tints) and `--focus-ring`; the light code block's keywords and bar ink. |
| `--brand-1-vivid-ink` | `#904c00` | The light code block's strings. |
| `--brand-1-800` | `#6c4a00` | The light code block's function names. |
| `--brand-2-300` | `#8ee6f2` | Dark-theme `--accent-2-ink` and `--track-y`. |
| `--brand-2-500` | `#3cc7dd` | Base: `--accent-2` lines and fills, `::selection`, the dark-theme focus ring. |
| `--brand-2-700` | `#067687` | Light-theme `--accent-2-ink` and `--track-y`. |
| `--code-bg` | `#1b140c` | The code block's ground. |
| `--code-line` | `#3b2e1e` | The code block's rules (the island bar's divider). |
| `--code-fg` | `#e8d9c3` | Plain code text. |
| `--code-token-comment` | `#8e7e67` | Code comments. |
| `--code-light-comment` | `#81715a` | The light code block's comments. |

The first ten are primitives; the last five are roles, set directly
because the code block's chrome follows accent 1's hue under an
override (its neutrals are low-chroma ambers by default). The code
token roles reach highlighted code only through the
`@half-built/astro/shiki/code-vars` transformer; without it Shiki
bakes the default hexes into the markup.

An override looks like this. It is the reference site's palette
editor output for the bases `#3cc74a` and `#3a7bd5`:

```css
/* half-built palette override, generated at ui.half-built-robots.com */
:root {
  --brand-1-300: #5be265;
  --brand-1-500: #3cc74a;
  --brand-1-vivid: #009f26;
  --brand-1-600: #07ab2b;
  --brand-1-700: #00811d;
  --brand-1-vivid-ink: #007219;
  --brand-1-800: #006615;
  --brand-2-300: #3c7dd7;
  --brand-2-500: #3a7bd5;
  --brand-2-700: #296ac3;
  --code-bg: #101810;
  --code-line: #263526;
  --code-fg: #cee2ce;
  --code-token-comment: #738772;
  --code-light-comment: #677b66;
}
```

Paste it inside `@layer site { }`, or leave it unlayered; either one
outranks the token layer, so it wins over the dark theme's
`:root[data-theme="dark"]` too.

The derivation walks each stop in OKLCH, hue held, until it clears its
WCAG gate against the ground it renders on:

- The 700 stops are light-theme text: 4.5:1 on white and on the
  accent's strongest tint (14% of the base mixed into white, the
  hover grounds).
- The 600 stop is a chart line: 3:1 on white.
- `--brand-2-300` is dark-theme text: 4.5:1 on `#111111`. A base that
  already clears it comes back as its own 300.
- `--brand-1-300`, `--brand-1-vivid`, `--code-fg`, and
  `--code-token-comment` are code text: 4.5:1 on the derived
  `--code-bg`.
- `--code-bg` and `--code-line` are the default code chrome moved to
  accent 1's hue, lightness and chroma held.
- The light code block's kin are text on white: `--brand-1-vivid-ink`
  (strings) at least 1.0 past the 700 and 6:1, `--brand-1-800`
  (function names) at least 1.0 past the strings and 7:1, and
  `--code-light-comment` 4.5:1.

The shipped defaults clear all of these. They are targets the
derivation satisfies, not a floor the system enforces on your behalf:
if you write your own values instead of deriving them, you own their
contrast. The bases themselves are yours too; the editor reports how
each reads (base 1 as text on the dark ground and the code block, both
as a fill on white) but prints the block either way.

WCAG 1.4.11 covers non-text graphical objects (chart lines, focus
indicators) at 3:1, not just body text, so the light theme's own
roles use the 700 stops rather than the 500 base for the same reason
the 600 stop exists: `--focus-ring` resolves to `--brand-1-700` and
`--track-y` to `--brand-2-700`, and `--track-x` uses `--brand-1-600`.
The dark theme keeps the 500 and 300 stops, which already clear the
same gate on the dark ground.

The reference site at `ui.half-built-robots.com` generates the block
for you: give its palette editor two base colors and it prints the
fifteen lines in the shape above. A build can run the same derivation
itself through `@half-built/tooling/palette` (`derivePalette` and
`overrideBlock`; see that package's README).

## Version notes

Changes a consumer meets at a pin bump, oldest first. The full history
is in the repository's git log.

- 0.2.0: `--brand-1-600` retuned to `#d1820f` to clear 3:1 on white.
- 0.2.0: the palette editor's override grew from six brand stops to
  the twelve lines in Theming (the code kin and the code chrome). An
  older six-line override still works; the code block keeps its amber
  defaults under it.
- 0.16.0: `.plate-frame`'s corner box opens the plate modal through
  `mountPlateFrames` in `@half-built/astro`.
- 0.19.0: the tooling preset limits `z-index` to `auto` or a
  `var(--z-*)` token (see Stacking). A breaking lint change, not
  autofixable.
- 0.24.0: the code block gains a light mode and the code bar a sun and
  moon toggle; the palette override grows to fifteen lines (the light
  code kin). An older twelve-line override still works; the light code
  block keeps its amber defaults under it. `.code-copy`'s look moved to
  `.code-tool`, and `ThemeToggle`'s glyph spans are now
  `.mode-toggle-moon` and `.mode-toggle-sun`.
- 0.24.0: print styles (`print.css`, a new `print` layer in
  `layers.css` between the package's components and `site`). The dark
  theme's roles now apply on screen only. Mark your own floating
  controls `.print-hidden`, and mount `print-links` from
  `@half-built/astro` for trimmed link addresses.

## Provenance

Extracted from the private `half-built-robots-blog` repository, where
this CSS was built and used in production. The decisions behind it are
in the [design record](https://github.com/curthenrichs/half-built-ui/blob/main/docs/design-record.md).
