# @half-built/tooling

Lint presets, the test kit, and the palette math for half-built sites.

## Contents

- [Requirements](#requirements)
- [Exports](#exports)
- [ESLint](#eslint)
- [Stylelint](#stylelint)
- [Prettier](#prettier)
- [Running the fixers](#running-the-fixers)
- [html-validate](#html-validate): the local copy and the inline-style
  allowlist
- [Test kit](#test-kit)
- [Screen readers](#screen-readers)
- [Palette](#palette)
- [Browser support floor](#browser-support-floor)
- [Version notes](#version-notes)
- [For contributors](#for-contributors)
- [Provenance](#provenance)

## Requirements

```sh
npm i -D @half-built/tooling eslint stylelint prettier typescript
```

Node `^22.13.0 || >=24`. Required peers: `eslint`, `stylelint`,
`prettier`. The ESLint preset's TypeScript tier also needs
`typescript` and a `tsconfig.json` (see ESLint). Optional peers:
`html-validate` (the html-validate preset) and `vitest` (the test
kit). The screen-reader kit needs `@playwright/test` and
`@guidepup/playwright` (optional peers) and `@guidepup/guidepup`, which
`@guidepup/playwright` asks for (see Screen readers). The test kit's
browser helpers also need `puppeteer-core`, installed by the consumer
and tested with 25.x. It is not declared as
a peer: npm walks optional peers when it resolves, and html-validate's
chain (vitest, @vitest/browser, webdriverio) caps puppeteer-core at
24.x, so declaring 25.x made a fresh install fail with ERESOLVE.

The test kit and the palette ship as TypeScript source with `.ts`
import specifiers. Vite, Vitest, and Astro load them as they are. Plain
Node does not, at any version: Node's type stripping refuses files
under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`),
with or without `--experimental-strip-types`. Import them from a Vitest
suite, an Astro or Vite build, or a script you run through one of
those. The presets and `browser-floor` are plain `.mjs` and JSON and
load anywhere.

## Exports

| Specifier | What it is |
|---|---|
| `@half-built/tooling/eslint` | Flat ESLint config (an array) |
| `@half-built/tooling/stylelint` | Stylelint config (JSON), for `extends` |
| `@half-built/tooling/prettier` | Prettier config object |
| `@half-built/tooling/htmlvalidate` | html-validate config (JSON); copy it, see html-validate |
| `@half-built/tooling/test-kit/browser-server.ts` | Preview server and headless Chrome helpers |
| `@half-built/tooling/test-kit/find-chrome.mjs` | `findChrome()` for plain Node scripts |
| `@half-built/tooling/test-kit/reflow.ts` | Reflow, text spacing and 200% text checks |
| `@half-built/tooling/test-kit/fresh-dist.ts` | Fails a suite that would read an old build |
| `@half-built/tooling/test-kit/helpers.ts` | jsdom and fake-timer helpers |
| `@half-built/tooling/test-kit/floor.mjs` | The browser-floor suite (import by path; see Browser support floor) |
| `@half-built/tooling/test-kit/screen-readers/config.mjs` | Playwright config for NVDA and VoiceOver runs |
| `@half-built/tooling/test-kit/screen-readers/consent-flows.mjs` | The consent flows as a screen reader hears them |
| `@half-built/tooling/test-kit/screen-readers/phrases.mjs` | Helpers for what a screen reader said |
| `@half-built/tooling/test-kit/screen-readers/runner-setup.mjs` | Readies a CI runner for a screen reader (a script) |
| `@half-built/tooling/palette` | The palette derivation and contrast math |
| `@half-built/tooling/browser-floor` | The browser support floor (JSON) |

## ESLint

```js
// eslint.config.mjs
import halfBuilt from "@half-built/tooling/eslint";

export default [...halfBuilt];
```

Add your own config objects after the spread; later entries win.

What the preset sets:

- `@eslint/js` recommended and `typescript-eslint` recommended for
  every file, plus `eslint-plugin-astro` recommended for `.astro`
  files.
- `**/*.ts`: the type-checked strict and stylistic tiers
  (`strictTypeChecked`, `stylisticTypeChecked`), with numbers allowed
  in template literals. Astro's virtual `<script>` files
  (`**/*.astro/*.ts`) match this glob too.
- The vertical-whitespace policy, through `@stylistic`'s
  `padding-line-between-statements`: a blank line after imports and
  directives, around interfaces, types, enums, classes, functions, and
  exports, and around any statement that spans several lines. Runs of
  one-line type aliases or re-exports may sit together. Also
  `curly: multi-line` (a body that drops to its own line takes braces)
  and `no-nested-ternary`. All but the last are autofixable with
  `eslint --fix`.
- Ignores `**/dist/`, `**/node_modules/`, `**/.astro/`, and
  `**/public/`.

File-scoped overrides, matched anywhere in the tree:

| Files | Globals |
|---|---|
| `**/scripts/**/*.mjs` | Node |
| `**/eslint.config.mjs` | Node |
| `**/src/pages/**/*.js` (Astro endpoints) | Node, plus `Response` |
| `**/*.astro/*.js` (client scripts in `.astro` files) and `**/src/pages/**/*.astro` | Browser |

The typed tier sets `tsconfigRootDir` to `process.cwd()`, so
TypeScript's project service looks for `tsconfig.json` from wherever
ESLint was started. Run ESLint from the project root, next to the
`tsconfig.json` that includes your `.ts` files. Started from a
subdirectory, every `.ts` file fails with "was not found by the
project service". A `.ts` file outside every tsconfig's `include`
fails the same way.

## Stylelint

In `.stylelintrc.json`:

```json
{
  "extends": ["@half-built/tooling/stylelint"]
}
```

```sh
npx stylelint "src/**/*.{css,astro}"
```

The preset handles `.astro` files itself (an override sets
`customSyntax: "postcss-html"` for `**/*.astro`), so no extra syntax
config is needed. It builds on `stylelint-config-standard` with the
empty-line rules on, so rules and comment groups get their own air,
and adds:

- `color-no-hex` everywhere except files named `tokens.css` and files
  in a `tokens/` directory (`**/tokens.css`, `**/tokens/*.css`). Put a
  site's own hex values in a token file and read them as `var(--...)`.
- No `ch` value on `width`, `min-width`, or `max-width`: a `ch`
  measure only ever caps prose, which the system never does. See the
  @half-built/css README, Prose width.
- `z-index` takes `auto` or a `var(--z-*)` token, any case of the
  property name. See the @half-built/css README, Stacking.
- The browser-floor rules: `plugin/use-baseline` and
  `half-built/require-fallback`. See Browser support floor.
- `property-no-vendor-prefix`, except `-webkit-mask` and
  `-webkit-mask-image`.
- `:global` is accepted as a pseudo-class (Astro's scoped styles).
- Ignores `**/dist/**`, `**/node_modules/**`, and `**/public/**`.

Everything is autofixable with `stylelint --fix` except the `z-index`
and floor rules, since a raw z-index needs a named rung chosen by hand
and a floor violation needs a fallback written by hand.

## Prettier

```js
// prettier.config.mjs
export { default } from "@half-built/tooling/prettier";
```

Prettier's defaults plus the Astro plugin, which ships with this
package and is handed to Prettier as an object, so it resolves from
here wherever your config lives. `astroCompressHTML` is set to
`"html"` to match Astro's own `compressHTML` default (`true`); a
consumer that turns `compressHTML` off in `astro.config.mjs` must
override `astroCompressHTML` to match, or the plugin reformats around
whitespace the build no longer collapses. `<style>` and `<script>`
bodies in `.astro` files are formatted too. Add `*.md` to
`.prettierignore` if your prose should stay as written.

To extend it, spread it:

```js
import halfBuilt from "@half-built/tooling/prettier";

export default { ...halfBuilt, printWidth: 100 };
```

## Running the fixers

Prettier keeps blank lines but never adds them, and the blank-line
policy belongs to the linters. Run Prettier first, then the two
linters' fixers, then Prettier once more to tidy what the fixers
rewrote:

```sh
npx prettier --write . && npx eslint --fix . && npx stylelint --fix "src/**/*.{css,astro}" && npx prettier --write .
```

## html-validate

`@half-built/tooling/htmlvalidate` is the house html-validate config:
`html-validate:recommended`, a `no-inline-style` allowlist, relaxed
`valid-id`, and `void-style`, `no-trailing-whitespace`,
`prefer-button`, and `long-title` off. Its `elements` entry lets a
`<ul>` or `<ol>` carry `role="list"`, which `.list-plain` in
`@half-built/css` needs; every other redundant role still fails. It
needs the optional `html-validate` peer.

### Keep a local copy

html-validate cannot `extends` this preset: it loads a JSON preset
from a package without the import attribute Node requires for JSON
modules, and fails with `ERR_IMPORT_ATTRIBUTE_MISSING`. So copy the
file into your project:

```sh
cp node_modules/@half-built/tooling/src/htmlvalidate.json .htmlvalidate.json
```

```sh
npx html-validate "dist/**/*.html"
```

Re-sync the copy at every pin bump of `@half-built/tooling` or
`@half-built/astro`: copy it again, then re-apply any local changes.
A release that adds a component writing a new inline property adds the
property here, and a stale copy fails validation on the package's own
markup; so does a copy without the `elements` entry. Your own additions go in your copy only; keep them in a short
list so the re-sync is easy.

### The inline-style allowlist

`no-inline-style` rejects every `style` attribute except these
properties. Each is there because a package component, or Shiki's code
highlighting, writes it inline:

| Property | Written by | What for |
|---|---|---|
| `height` | `Spacer` | The spacer's height in px (`size`). |
| `background-image` | `CategoryCard` | The card's image, as a CSS background. |
| `--gallery-cols` | `Gallery` | The column count (`columns`). |
| `object-position` | `PostCard` | The hero image's focal point (`heroPosition`). |
| `color` | Shiki | Token colors on highlighted code spans and the `<pre>`. |
| `background-color` | Shiki, `Palette` | The `<pre>` ground; each palette swatch's color. |
| `overflow-x` | Shiki | `overflow-x: auto` on the `<pre>`. |
| `font-style` | Shiki | Italic comments (the house code theme). |
| `--meter-fill` | `Meter` | The filled share, in percent. |
| `--meter-segments` | `Meter` | The segment tick count. |
| `--range-segments` | `Field` (`type="range"`) | The slider's tick count (`ticks`). |
| `--scale-at` | `Meter`, `Field` (`type="range"`) | Where each scale label sits along the bar. |
| `--yt-aspect` | `YouTubeEmbed` | The frame's aspect ratio, as `w / h`. |

Shiki's styles come from Astro's own highlighting (Markdown code and
the `Code` component), with or without the
`@half-built/astro/shiki/code-vars` transformer, which swaps the hex
values for `var()` and leaves the property names as they are.

`SmartImage` passes its `style` prop through and `Field` merges its
own; whatever a caller puts there must also be on this list, or added
to your copy.

## Test kit

`browser-server.ts`, `reflow.ts`, `fresh-dist.ts` and `helpers.ts` are TypeScript
source; import them from Vitest (see Requirements). `find-chrome.mjs`,
the screen-reader kit and the floor kit are plain JavaScript.

From `@half-built/tooling/test-kit/browser-server.ts` (needs
`puppeteer-core`):

- `findChrome()`: returns the absolute path to a local Chrome or
  Chromium install; throws naming every path it checked. `CHROME_PATH`
  overrides the search when set. The built-in candidates cover Windows,
  the ubuntu-latest CI runner, and macOS (Chrome and Chromium). It
  also ships alone as plain JavaScript,
  `@half-built/tooling/test-kit/find-chrome.mjs`, for a Node script
  outside Vitest, since Node will not load the `.ts` modules from
  `node_modules`.
- `startPreview(port, readyPath, { requireChrome? })`: spawns `astro
  preview` on `port` and resolves once `readyPath` answers 200. It
  probes `localhost`, `127.0.0.1`, and `[::1]`, so it finds the server
  wherever `localhost` bound (in a container that can be `::1` alone).
  Refuses to run against a port something else already answers on any
  of the three. It locates Chrome first, so a machine without one fails
  before serving; a suite that drives its own browsers (Playwright in
  its own Docker image, which has no Chrome) passes
  `requireChrome: false`. If the wait fails (a 404, a crashed server,
  or a timeout) it stops the server it just spawned before rethrowing,
  so a failed run never leaks a process holding the port. The server
  also stops when the process that started it is killed
  (`preview-guard.mjs`).
- `stopPreview(server)`: kills the server's whole process tree; safe to call on a server that never started.
- `launchChrome(opts?)`: launches headless Chrome with a stated desktop
  pointer (`hover`, fine `pointer`) so hover-gated code does not
  silently decline to mount on a CI runner with no input devices.
  WebGL works without a GPU too, through Chrome's software renderer
  (slow on a small runner).
  `{ scrollbars: true }` keeps the real scrollbars headless Chrome
  hides by default, for a test of a layout that breaks only when a
  scrollbar takes width. Assert the scrollbar's width is above 0 in
  such a test, so a runner with overlay scrollbars fails it loudly
  instead of passing it.
- `warmUp(browser, url)`: loads `url` once in a throwaway page. Call it
  in `beforeAll` after `launchChrome`, so Chrome's first, slowest
  render is paid inside the hook's budget instead of by whichever
  test opens a page first.
- `desktopPage(browser, width?, height?)`: opens a desktop-viewport
  page.
- `phonePage(browser, width?, height?)`: opens a touch, phone-viewport
  page, which flips `(hover: none)` and `(pointer: coarse)` on for that
  page over the launch setting.
- `stopMotion(page)`: adds `NO_MOTION`, a style that turns off
  transitions, animations and smooth scrolling, so a test never reads a
  color or a box mid-flight. Without it, a smooth scroll started by
  `focus()` can still be moving when the test clicks, so the click
  lands on whatever has scrolled under the pointer. Call it again after
  each navigation, because a new document drops the style.

```ts
import {
  startPreview,
  stopPreview,
  launchChrome,
  desktopPage,
} from "@half-built/tooling/test-kit/browser-server.ts";
```

From `@half-built/tooling/test-kit/reflow.ts` (needs `puppeteer-core`),
for WCAG 1.4.10 reflow, 1.4.12 text spacing and 1.4.4 resized text,
which axe does not check:

- `REFLOW_CONDITIONS`: three `{ label, width, height, css }` entries. A
  320x640 window (a 1280px one at 400% zoom), 390x844 with the 1.4.12
  spacing overrides, and 390x844 at 200% text.
- `reflowPage(page, url, condition)`: sizes the page as a touch screen,
  loads `url`, stops motion and adds the condition's style. Set up
  storage or routes on the page first.
- `sideways(page)`: resolves `{ page, out, cut }`: how far the page
  scrolls sideways past the window, the elements crossing its sides
  outside a scrolling box, and text cut off inside its own box. An open
  modal dialog is measured alone. A page passes with `page <= 0` and
  both lists empty.

```ts
for (const condition of REFLOW_CONDITIONS) {
  const p = await reflowPage(await phonePage(browser), `${ORIGIN}/`, condition);
  const got = await sideways(p);

  expect(got.page).toBeLessThanOrEqual(0);
  expect(got.out).toEqual([]);
  expect(got.cut).toEqual([]);
}
```

From `@half-built/tooling/test-kit/fresh-dist.ts`:

- `assertFreshDist(dist, sources)`: throws, naming the file, when
  anything in `sources` (files or directories, `node_modules` and
  `.astro` skipped) changed after the newest file in `dist`, or when
  there is no `dist`. Call it from a Vitest `globalSetup`.

From `@half-built/tooling/test-kit/helpers.ts`:

- `stubRafOnFakeTimers()`: stubs `requestAnimationFrame` and
  `cancelAnimationFrame` on a self-advancing frame clock, for suites
  under `vi.useFakeTimers()`. Undo with `vi.unstubAllGlobals()`.
- `polyfillDialog()`: fills in `HTMLDialogElement.prototype.showModal`,
  `.show`, and `.close` where jsdom has not implemented them, so a suite
  exercises the component's logic rather than jsdom's gaps.
- `stubResizeObserver()`: stubs the `ResizeObserver` jsdom lacks with
  one you drive by hand. `observe()` calls the callback once, as a real
  observer does when it starts watching, and `disconnect()` stops it.
  The returned `fire()` calls every observer still watching, as a size
  change would, and `observing()` counts them. Undo with
  `vi.unstubAllGlobals()`.
- `recordingContext()`: returns a `RecordingContext` whose `ctx` is a
  fake 2D canvas context recording every draw call (with the style
  fields in effect at call time) into `calls`, and whose `ops(op)`
  filters `calls` down to one operation.
- `CanvasCall`: the shape of one recorded canvas call (`op`, `args`,
  and the style snapshot).
- `RecordingContext`: the shape `recordingContext()` returns (`calls`,
  `ops`, `ctx`).

## Screen readers

The consent flows from `@half-built/astro` under real screen readers,
through [Guidepup](https://www.guidepup.dev/): NVDA with Chromium on
Windows and VoiceOver with WebKit on macOS. Each test drives the
reader's own cursor and asserts on the phrases it spoke. The half-built
ui site runs this kit in CI on every push.

The kit is plain `.mjs` with `.d.mts` types beside each module.
Playwright does not transform TypeScript under `node_modules`, so,
unlike the rest of the test kit, it loads in a Playwright run as it is.

```sh
npm i -D @playwright/test @guidepup/playwright @guidepup/guidepup
```

A config file, for example `sr/playwright.config.ts`:

```ts
import { defineScreenReaderConfig } from "@half-built/tooling/test-kit/screen-readers/config.mjs";

export default defineScreenReaderConfig({ port: 4400 });
```

`defineScreenReaderConfig({ port, cwd?, command?, testDir?, testMatch?, outputDir? })`
returns a Playwright config with an `nvda` project (Desktop Chrome) and
a `voiceover` project (Desktop Safari), one worker, headed browsers,
one retry, and the `github` reporter on GitHub Actions. It starts
`command` (default `npx astro preview --port <port>`) in `cwd` (default
`..`, the parent of the config's folder) and refuses to reuse a server
already on the port. It collects `*.sr.ts` from `testDir` (default
`.`), and results land in `outputDir` (default `./results`). Relative
paths resolve from the config file's folder. Pick a port no other suite
uses.

A spec file, for example `sr/consent.sr.ts`:

```ts
import { consentFlows } from "@half-built/tooling/test-kit/screen-readers/consent-flows.mjs";

consentFlows();
```

`consentFlows({ bannerPath?, cookiesPath?, copy? })` registers the
banner test once per page in `bannerPath` (one path or a list, default
`/`) and one cookies page test. List a quiet page, one where nothing
else on the page reacts to a consent change: embeds that rewrite
themselves on the choice can make NVDA re-read the page and mask a
confirmation it would not otherwise speak. The banner test starts on the
"Skip to cookie choices" link, chooses All cookies, hears the
confirmation and hides the banner. The cookies page test opens
`cookiesPath` (default `/cookies/`), allows additional cookies and
hears the saved line on two saves in a row. Each test writes its whole
spoken-phrase log to `spoken-phrases.json` in its results folder, pass
or fail. `copy` takes the labels a site passes to `ConsentBanner` and
`ConsentSettings` where they differ from the defaults (`skipLabel`,
`allLabel`, `allDone`, `hideLabel`, `onLabel`, `saveLabel`,
`savedLine`). `CONSENT_COPY` holds the defaults.

A run takes over the machine's screen reader, so it belongs on a CI
runner. Ready the runner first:

```sh
node node_modules/@half-built/tooling/src/test-kit/screen-readers/runner-setup.mjs <nvda|voiceover>
```

It runs the pinned `@guidepup/setup` (`GUIDEPUP_SETUP`): `setup --ci`
with one retry (`--macos-record` for VoiceOver, which films a failed
setup into `./recordings`), then `install` for the reader, then on
macOS turns hot corners off, since the bottom-right corner's Quick Note
took VoiceOver's focus in the banner flow. Run it under Node 24 or
later; on 22 Guidepup's setup crashes while printing why it failed.
`--desktop` is for a session on your own machine: setup runs
interactive, with no retry and no recording, and hot corners are left
alone. A GitHub Actions job, after `npm ci` and the site build:

```yaml
- run: npx playwright install ${{ matrix.browser }}
- uses: actions/setup-node@v5
  with:
    node-version: 24
- run: node node_modules/@half-built/tooling/src/test-kit/screen-readers/runner-setup.mjs ${{ matrix.reader }}
- run: npx playwright test --config sr/playwright.config.ts --project ${{ matrix.reader }}
```

The matrix pairs `nvda` with `windows-latest` and `chromium`, and
`voiceover` with `macos-latest` and `webkit`. The `screen-readers`
job in the ui repo's `.github/workflows/ci.yml` is a full example.

From `phrases.mjs`, for specs of your own:

- `normalize(phrase)`, `says(phrase, ...parts)`, `countSaid(log, ...parts)`:
  loose matching that ignores case, punctuation and apostrophes, where
  a substring is enough.
- `nextUntil(sr, parts, max?)`: steps the reader forward until it
  speaks every part, or fails naming what it heard last.
- `expectStartsOn(sr, parts, timeoutMs?)`: fails unless the reader
  speaks the phrase without moving, naming what it heard and, on macOS,
  the app in front.
- `pressAndHear(sr, parts, timeoutMs?)` and `expectHeardOnPress(sr,
  parts)`: press what the reader is on and listen for the phrase. On
  macOS VoiceOver's last phrase is read live (`voiceOverPhrase()`),
  because Guidepup's own VoiceOver log adds nothing between commands
  and misses a live region that speaks late.
- `waitHeard(sr, parts, { times?, timeoutMs?, since? })` and
  `listen(read, parts, timeoutMs)`: poll for a phrase and report what
  was heard, for counting misses instead of failing on the first.
- `frontmostApp()`: the app in front on macOS, for naming a runner
  dialog that took the reader.
- `saveSpokenLog(sr, testInfo)`: writes the spoken-phrase log; call it
  from `afterEach`.

## Palette

`@half-built/tooling/palette` is the accent-palette math behind the
reference site's palette editor. A consumer's build can use it to
derive a compliant override from two base colors and to assert the
contrast of whatever it ships. It is pure functions with no DOM, so
it also runs in a browser bundle (the editor imports it that way).

```ts
import { derivePalette, overrideBlock } from "@half-built/tooling/palette";

const css = overrideBlock(derivePalette("#3cc74a", "#3a7bd5"));
```

- `derivePalette(base1, base2)`: the full override for two accent
  bases, a `PaletteOverride` of fifteen properties: both brand ramps
  (`--brand-1-300`, `-500`, `-vivid`, `-600`, `-700`, `-vivid-ink`,
  `-800`; `--brand-2-300`, `-500`, `-700`) plus the code island's
  chrome (`--code-bg`, `--code-line`, `--code-fg`,
  `--code-token-comment`, `--code-light-comment`). The light code
  block's kin step deeper on white: strings at least 1.0 of contrast
  past the 700, function names at least 1.0 past the strings. Each stop is
  walked in OKLCH until it clears its WCAG gate against the ground it
  renders on. The light text stops (the 700s) must hold 4.5:1 on the
  paper and on the accent's strongest tint, `TINT_MAX` of the base
  mixed into the paper (`tintGround`), since accent text sits on those
  tints in buttons and summaries. The shipped amber pair returns the
  package's own tokens exactly. The @half-built/css README, Theming,
  lists every gate.
- `readBases(base1, base2)`: the bases' own ratios and pass flags (as
  text on the dark ground, as a fill on light paper, and for base 1,
  as code keyword ink on its derived code ground).
- `overrideBlock(palette)`: the override as a ready-to-paste `:root`
  block, in `RAMP_ORDER`, under a one-line comment.
- `contrastRatio(a, b)`: the WCAG 2.x ratio between two CSS colors,
  through culori's `wcagContrast`; throws on a string culori cannot
  parse.
- `RAMP_ORDER`: the fifteen keys in print order. `SHIPPED_B1`
  (`#ffaa3c`) and `SHIPPED_B2` (`#3cc7dd`): the default bases.
- The grounds the gates are measured against: `LIGHT_PAPER`
  (`#ffffff`), `DARK_GROUND` (`#111111`), and `CODE_GROUND`
  (`#1b140c`, the code block).
- The code chrome references the hue swap starts from: `CODE_LINE`
  (`#3b2e1e`), `CODE_FG` (`#e8d9c3`), and `CODE_COMMENT` (`#8e7e67`).
- `TINT_MAX` (`0.14`): the strongest accent tint the packages paint
  under text.
- `tintGround(color, ground, share)`: `color-mix(in srgb, color share,
  ground)` as a hex, for 6-digit hex inputs. `tintGround(base,
  LIGHT_PAPER, TINT_MAX)` is the tint the 700 stops are checked on.
- Types: `PaletteOverride`, `BaseReadout`, `Base1Readout`.

The package's tests pin every ground and shipped stop to
`@half-built/css`'s tokens, so they move together.

## Browser support floor

The packages support Chrome 99, Edge 99, Firefox 98, and Safari 15.4
on macOS and iOS (early 2022), with Chrome and Firefox for Android at
their desktop versions. Below that, `@layer` is missing and
every layered rule drops, and the modals' `<dialog>` is missing in
Firefox 97.

The floor is recorded once, in `@half-built/tooling/browser-floor`: a
JSON object mapping web-features browser ids to minimum versions, as
strings.

```json
{
  "chrome": "99",
  "chrome_android": "99",
  "edge": "99",
  "firefox": "98",
  "firefox_android": "98",
  "safari": "15.4",
  "safari_ios": "15.4"
}
```

```js
import floor from "@half-built/tooling/browser-floor" with { type: "json" };
```

The stylelint preset enforces it with `stylelint-plugin-use-baseline`
at `available: 2021`, a bucket entirely below the floor, so anything
newer is reported. The features between that bucket and the floor are
allowlisted in the preset. Each one is either supported at the floor
(the package tests check its support data against `browser-floor`),
degrades harmlessly below it, or is compiled away at build time. A
consumer that needs a harmless one-off can use a
`stylelint-disable-next-line plugin/use-baseline` comment with its
reason.

`color-mix()` and the dynamic viewport units (`dvh`, `svh`, `lvh`) are
newer than the floor but fine to use with a fallback, so the preset's
own rule, `half-built/require-fallback`, checks them instead. A plain
value works as the fallback only when the new value holds no `var()`
or `env()`: then the declaration must come straight after a plain
declaration of the same property (`min-height: 100vh; min-height:
100dvh;`), and a browser that drops the new value keeps the old one. A
value that holds `var()` or `env()` parses everywhere, so a browser
without the feature drops it at computed time and the property acts as
`unset`, not as the plain value before it: a non-inherited property
such as `background` goes to its initial value (transparent), an
inherited one such as `color` takes the parent's. Such a value,
and any custom property holding one of these features, must sit inside
an `@supports` block that tests the same feature:

```css
.box {
  background: var(--surface);
}

@supports (color: color-mix(in srgb, red, red)) {
  .box {
    background: color-mix(in srgb, var(--accent-1) 6%, var(--surface));
  }
}
```

The same rule requires `mask` and `mask-image` to come straight after
their `-webkit-` twins, since Chrome below 120 knows only the prefixed
forms; the preset's vendor-prefix rule lets those two through.

The lint holds the floor's age. The repository's demo site also runs
in browsers two ways: every page in Playwright's current Chromium,
Firefox, and WebKit, for engine differences, and the pages, the
fallback grounds, and the image loading state in the floor engines
themselves (Chromium 99, Firefox 98, WebKit 15.4).

### The floor suite

`test-kit/floor.mjs` runs a built site in the floor engines with
`node --test`. Old Playwright releases bundle them: Chromium 99 from
1.18, Firefox 98 and WebKit 15.4 from 1.21. Keep them in a folder of
their own, so their browser downloads never reach the main install:

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "install-browsers": "node node_modules/playwright-chromium-99/cli.js install chromium && node node_modules/playwright/cli.js install firefox webkit",
    "test": "node --test run.mjs"
  },
  "devDependencies": {
    "axe-core": "4.13.0",
    "playwright": "npm:playwright@1.21.1",
    "playwright-chromium-99": "npm:playwright@1.18.1"
  }
}
```

The kit imports only Node, so the folder's `run.mjs` imports it by
path and passes in the engines and axe from its own install:

```js
import { createRequire } from "node:module";
import { firefox, webkit } from "playwright";
import { chromium } from "playwright-chromium-99";
import { floorSuite } from "../../node_modules/@half-built/tooling/src/test-kit/floor.mjs";

const require = createRequire(import.meta.url);

floorSuite({
  dist: new URL("../../dist/", import.meta.url),
  engines: { chromium, firefox, webkit },
  axe: require.resolve("axe-core/axe.min.js"),
  pages: ["/", "/about/", "/404.html"],
});
```

It serves `dist` on a free port (a directory serves its `index.html`, a
missing path serves `404.html` with a 404) and, in each engine:

- checks the engine is its `browser-floor` version and has no
  `color-mix()`;
- renders each of `pages` at 390px wide: a `header`, `main` and
  `footer` with a box, the layered tokens applied, no sideways scroll
  against the page's client width, and no page or console errors.

Options add checks:

- `ecosystem: { fixture, text }` serves `fixture` as the footer
  island's `ecosystem.json` and waits on each page for the footer to
  show `text`, which proves the page's scripts ran.
- `fallbacks` (selectors) and `fallbackPages` (default `["/"]`): each
  rendered box paints a ground and holds AA contrast, in both themes,
  at rest and hovered, at 390px and 1280px.
- `consentPath`: the consent banner docks to the viewport bottom,
  carries its height in `--consent-h`, and closes after a choice.
- `lightboxPath`: the first lightbox link in `main` opens an image and
  Escape closes it.
- `imageLoading: { path, target }`: with the images held, the `target`
  frame shows the loading state (isolated, label centered, dots
  stepping), clears once they load, and keeps all three dots under
  reduced motion.

`setTheme(page, theme)` is exported too: it sets the root's
`data-theme` and resolves once the color transitions the change started
have finished, so a contrast read never lands mid-fade. The suite's
theme checks use it.

In CI the old engines need the system libraries of the Ubuntu they were
built for: run the job in `mcr.microsoft.com/playwright:v1.21.1-focal`
with Node 22 from `actions/setup-node` (the image's Node 16 has no
`node:test`), and set `HOME: /root` on the test step, since Firefox
refuses to start as root in another user's home. The floor folder
needs the kit and `browser-floor.json`, so a job that skips the main
install carries `node_modules/@half-built/tooling/src` in its build
artifact.

## Version notes

Changes a consumer meets at a pin bump, oldest first. Each is a
breaking lint change.

- 0.19.0: the `z-index` rule (`auto` or `var(--z-*)` only). Not
  autofixable.
- 0.20.0: the browser-floor rules. A consumer's CSS that uses a
  feature above the floor without a fallback, or puts a `var()` or
  `env()` value straight after a plain fallback, fails lint and moves
  the value behind `@supports` as shown above. Not autofixable.
- 0.21.0: the Prettier preset formats `<style>` and `<script>` bodies
  in `.astro` files, which it skipped before. Autofixable with
  `prettier --write`.

## For contributors

In the half-built-ui repository the presets are dogfooded by relative
path from the root configs, and `npm run lint:fix` runs the fixer
sequence above over the whole workspace. The floor allowlist is
maintained there: a new `plugin/use-baseline` exemption needs a row in
the allowlist table of the tooling package's `stylelint-baseline`
test, which fails if the preset and the table disagree. A component
that writes a new inline property adds it to `htmlvalidate.json` and
to the allowlist table above; the `inline-style-allowlist` test fails
until both are done.

## Provenance

Extracted from the private `half-built-robots-blog` repository, where
this configuration was built and used in production. The decisions
behind it are in the [design record](https://github.com/curthenrichs/half-built-ui/blob/main/docs/design-record.md).
