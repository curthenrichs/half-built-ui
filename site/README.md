# site

The kitchen-sink demo for the half-built design system. It consumes
`@half-built/css`, `@half-built/astro`, and `@half-built/tooling`
through their package specifiers only, never a relative import into
the sibling packages, so its build is the workspace's build gate. A
passing build proves the packages' source and exports the way a
consumer imports them. It does not prove the packed tarballs: the
workspace links the package directories, so files missing from a
package's `files` list would still resolve here.

It is also where a palette override block gets generated. The palette
editor takes two base colors, derives the rest of the override (the
dependent ramp stops and the code island's chrome), and prints a
ready-to-paste override (the shape is documented in
`packages/css/README.md`).

It is the reference site at `ui.half-built-robots.com`, live on
Cloudflare Pages since 2026-09-07. `main` deploys to production and
`dev` builds the preview.

## Pages and consent

Besides the demo, the site has its own privacy, cookies,
accessibility and terms pages, linked from the footer's Rules column.
It adopts the consent banner like any consumer, under the
`hbui-consent` key, and `/cookies/` holds the settings control and the
list of everything the site keeps in the browser. The browser suite
fails if the site writes a storage key that list does not name, so a
new key means a new entry there.

`src/layouts/Base.astro` mounts the islands the pages use, the
consent banner, the settings control and the slider fill among them;
a new island in the packages is demoed only once it is mounted there.

## Screen readers

A nightly workflow (`.github/workflows/screen-readers.yml`, also run
by hand) drives the consent flows with real screen readers through
Guidepup: NVDA with Chromium on Windows and VoiceOver with WebKit on
macOS. It proves that a reader can reach the banner from the "Skip to
cookie choices" link, choose All cookies, and hear the confirmation,
and that the cookies page speaks its saved line on every save, not
just the first. The config, the flows and the runner setup come from
`@half-built/tooling`'s screen-reader kit, used here exactly as a
consumer uses it: `sr/playwright.config.ts` and `sr/consent.sr.ts`
only call it. They run with `npm run test:sr`, which is kept out of
`npm test` and `test:browser`. Every
run uploads the spoken-phrase logs. It does not gate pushes or
releases: hosted runners make screen-reader timing flaky, so a red
night means reading the log, not a blocked release. NVDA is the
supported reader, and its failure turns the night red. VoiceOver is
experimental until it has a longer nightly record, so its failure marks
only its own job.

`sr/live-regions.diag.ts` measures which live-region writes VoiceOver
speaks, for a session on a real Mac. It runs the real cookies page, the
real banner, and variants of the status line served by
`sr/fixtures/server.ts`, each over ten fresh page loads, and writes
`sr/results/live-regions-summary.txt`. It runs by hand with `npm run
test:sr:diag`, never from a workflow. On the Mac, `bash
site/sr/mac-setup.sh` installs and builds the site and readies
VoiceOver. It then prints the session's commands. `npm run sr:fixtures`
serves the variants at `http://127.0.0.1:4401/live-regions/` for a pass
in Safari.

## Development

From the repo root:

```
npm install
npm run dev --workspace site
```

To build the way CI and Cloudflare Pages do:

```
npm run build:site
```

That root script is `npm run build --workspace site`.

## Cloudflare Pages build settings

- Root directory: the repo root (NOT `site/`; Pages runs install and
  build inside the root directory, and the workspace install that
  resolves the sibling packages only exists at the repo root)
- Build command: `npm run build --workspace site`
- Output directory: `site/dist`
- Production branch: `main` (auto-deploys)
- Preview branch: `dev`
- Workspace source: the lockfile links the workspace packages, so
  Pages builds the site from the packages' source in the same commit,
  not from the registry. The site's `@half-built/*` pins in
  `site/package.json` must equal the package version, or the install
  stops linking the workspace copies.
