# CLAUDE.md

Guidance for Claude Code when working in this repo. `README.md` is for
people: the package map, provenance, and release rules. This file is
the rules for working here.

## What this is

The half-built design system, extracted from half-built-robots.com and
published on npm as `@half-built/css`, `@half-built/astro`, and
`@half-built/tooling` (first published 2026-09-04). An npm-workspaces
monorepo; `site/` is a private kitchen-sink demo that consumes only
the published package specifiers and is the build gate. The blog is
the reference consumer; BEADZ adopts later. The decisions that still
bind are in `docs/design-record.md`; change it in the same commit as
any decision it records. Specs and plans under `docs/superpowers/` are
local working files, gitignored and never committed.

## Boundaries

- Henry never enters this repo in any form: no artwork, no engine, no
  file whose name contains henry. Branded marks stay site-side in the
  consumers; the package's default glyphs are Lucide (ISC, see
  `packages/astro/ICONS-LICENSE`, which ships in the tarball).
- Nothing here reads a consumer's content, config values, or voice.
  A component that needs site data takes it as typed props (see
  `packages/astro/src/components/models.ts`). If a change seems to
  need blog-specific knowledge, it belongs in the blog, not here.
- Design rules are set from the blog; BEADZ is a prototype and is not
  a source of values or design authority. Tune new values for the
  blog's accessibility gates (WCAG AA).
- The demo site uses neutral sample data and geometric placeholder
  images, never blog content or photos: SVGs, plus raster copies of
  the same placeholders where the image pipeline needs a raster to
  run (SVGs pass through untransformed).

## Workflow and releases

- Day-to-day work folds into `dev`; `main` moves by deliberate merge.
  The committed `.githooks/pre-push` refuses direct pushes to main
  (activate per clone: `git config core.hooksPath .githooks`; escape:
  `ALLOW_MAIN_PUSH=1`).
- Releases: merge to main, bump the fixed version across all three
  packages, tag `vX.Y.Z`, push the tag. Wait for CI on main to pass
  before tagging: `release.yml` does not rerun it. It verifies the tag
  equals the version, the commit is on main, and CI passed there for
  that commit (`scripts/ci-passed.mjs`), then publishes via npm trusted
  publishing (OIDC, no tokens, provenance automatic); a rerun skips
  versions already on npm from the same commit. No changesets, no
  version bots, no Dependabot; consumers bump their exact pins by
  hand.
- Consumers never patch `node_modules`: a defect found downstream is
  fixed here, released as a patch, and the consumer bumps its pin.
- CI (`ci.yml`) runs tests, `npm run lint` (eslint, stylelint, and the
  Prettier check, all from the tooling presets), the site build, and
  then the type gate (`tsc --noEmit` over every project, `astro
  check` on the site) on branch pushes (no `pull_request` trigger),
  plus the browser suites in current Chromium, Firefox, and WebKit and
  the floor job (`site/floor`, the demo in Chromium 99, Firefox 98, and
  WebKit 15.4), and the consent flows under NVDA and VoiceOver
  (`screen-readers`, on Windows and macOS runners); a tag push fires only `release.yml`, which requires
  main's CI run for that commit, so a release waits on all of them.
- CI gates npm releases, not the ui site (owner, 2026-12-20): Pages
  builds `main` alongside CI, and that is settled. Don't propose
  Actions-driven deploys or required checks.

## House style

- **STOP REIMPLEMENTING AD HOC IMPLEMENTATIONS. USE EXISTING GOOD
  PATTERNS AND SUGGEST REFACTORS TO KEEP THE PATTERNS CLEAN.** (owner,
  2026-11-29). A component or site rule applies the pattern class,
  token or component whole (`patterns.css`, the tokens, `PlateFrame`,
  `Button`, `Field`), never a partial copy of it; `demo-coverage` and
  `token-audit` tests hold some of this. When a pattern lacks something,
  or the same pieces get reassembled in two places, propose the
  refactor first.

- No em dashes anywhere: code comments, docs, READMEs.
- Formatting and whitespace are tooling's job, never a hand pass
  (owner, 2026-09-10). Prettier (the tooling preset, defaults plus the
  Astro plugin) settles line structure; eslint's padding rule and
  stylelint's empty-line rules enforce the blank lines between blocks,
  since Prettier keeps blank lines but never adds them. `npm run
  lint:fix` applies all three in the order that converges (Prettier,
  eslint, stylelint, Prettier again); `npm run lint` must stay clean.
  A style you want enforced goes into the presets in
  `packages/tooling/src/`, so every consumer gets it at the next pin.
- The three presets are dogfooded by relative path from the root
  `eslint.config.mjs`, `.stylelintrc.json`, and `prettier.config.mjs`,
  since this repo cannot depend on its own package. eslint also forbids
  non-null assertions and String.match where RegExp.exec works.
- An `eslint-disable-next-line` above a statement Prettier may reflow
  is fragile: the violation moves to a later line, the directive goes
  unused, and `--fix` deletes it. Prefer code that needs no directive.
- Package READMEs ship in the tarballs; keep them truthful, and
  remember edits reach npm only at the next publish.

## Consumer notes (learned at the blog swap)

- Wildcard subpath imports need explicit extensions under tsc bundler
  mode: `@half-built/astro/lib/slug.ts`, `.../components/Shell.astro`.
- `Masthead.astro` is an exports alias for `SiteHeader.astro`.
- html-validate cannot `extends` the package's JSON preset (upstream
  import-attribute gap); consumers keep a local copy of
  `htmlvalidate.json`.
  So a component that sets a new inline property (`--meter-*`,
  `--yt-*`, `--range-segments`) adds it to the preset's
  `no-inline-style` allowlist and says in its README that local copies
  need it too; the blog's copy is updated at its pin bump.
- The css breakpoints are `@custom-media`; consumers wire
  postcss-custom-media plus postcss-global-data fed the breakpoints
  file (recipe in `packages/css/README.md`).

## History

The 11.3 move was verbatim from the blog, proven byte-identical by a
manifest-driven verify-move gate that retired once the blog swapped
onto the published packages; both live in git history. Future work
here is normal library development, gated by the suites, the demo
build, and the blog's parity discipline at each pin bump.
