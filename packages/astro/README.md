# @half-built/astro

Astro components, islands, and pure helpers for the half-built design
system. The components render the classes of
[`@half-built/css`](https://www.npmjs.com/package/@half-built/css);
the islands are small client scripts that add behavior to that markup.

## Contents

- [Getting started](#getting-started)
  - [Install](#install)
  - [PostCSS for the breakpoints](#postcss-for-the-breakpoints)
  - [CSS import order](#css-import-order)
  - [A base layout](#a-base-layout)
  - [Islands that mount themselves](#islands-that-mount-themselves)
- [Layout components](#layout-components)
  - [Shell](#shell)
  - [SiteHeader (Masthead)](#siteheader-masthead)
  - [ThemeToggle](#themetoggle)
  - [Footer](#footer)
  - [TwoColumn](#twocolumn)
  - [Widget and LinkListWidget](#widget-and-linklistwidget)
  - [PostCard](#postcard)
  - [CategoryCard](#categorycard)
  - [Pagination](#pagination)
  - [PostNavigation](#postnavigation)
  - [AuthorBox](#authorbox)
  - [Toc](#toc)
  - [StatLedger](#statledger)
  - [Meter](#meter)
  - [Field](#field)
  - [Popout](#popout)
  - [Subscribe](#subscribe)
  - [ConsentBanner](#consentbanner)
  - [ConsentSettings](#consentsettings)
  - [SmartImage](#smartimage)
  - [LightboxLink](#lightboxlink)
  - [CornerBadges](#cornerbadges)
  - [Icon](#icon)
- [Content components](#content-components)
  - [BlogImage](#blogimage)
  - [Gallery and GalleryImage](#gallery-and-galleryimage)
  - [MediaText](#mediatext)
  - [Walkthrough and Step](#walkthrough-and-step)
  - [Button](#button)
  - [Callout](#callout)
  - [CodeBlock](#codeblock)
  - [Group](#group)
  - [Quote](#quote)
  - [Spacer](#spacer)
  - [Palette](#palette)
  - [EditorNote](#editornote)
  - [ExcerptStart](#excerptstart)
  - [PostLink and WhenPublished](#postlink-and-whenpublished)
  - [YouTubeEmbed](#youtubeembed)
- [Islands](#islands)
  - [The island contract](#the-island-contract)
  - [Mount functions](#mount-functions)
  - [Consent module](#consent-module)
  - [Ecosystem](#ecosystem)
  - [Lightbox](#lightbox)
  - [Path player](#path-player)
  - [Plate frame](#plate-frame)
  - [Image loading state](#image-loading-state)
  - [Search flyout](#search-flyout)
  - [Other script exports](#other-script-exports)
- [Lib](#lib)
  - [Derived excerpts](#derived-excerpts)
- [Build plugins](#build-plugins)
  - [Code theme and live code colors](#code-theme-and-live-code-colors)
  - [Footnote separators](#footnote-separators)
- [Import notes](#import-notes)
  - [Internal modules](#internal-modules)
  - [Inline styles and html-validate](#inline-styles-and-html-validate)
- [Provenance](#provenance)

## Getting started

### Install

```sh
npm install @half-built/astro @half-built/css
npm install --save-dev postcss-custom-media @csstools/postcss-global-data
```

`@half-built/astro` declares one peer dependency, `astro` `^5.0.0`. It
does not declare `@half-built/css`, but its components render that
package's classes and its scoped styles use its breakpoints, so a site
needs both. The packages are released together at one version number;
pin both to the same exact version.

### PostCSS for the breakpoints

The package components' scoped styles use the css package's
`@custom-media` breakpoints (`--bp-phone` and friends). Browsers do not
resolve `@custom-media`, so the build must. Install the two PostCSS
plugins above and add a `postcss.config.mjs` at the site root:

```js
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

`postcss-global-data` injects the breakpoint definitions into every
stylesheet Vite processes, Astro scoped styles included, before
`postcss-custom-media` resolves them. A package component's scoped
style can then use `--bp-phone` without importing anything. Vite reads
`postcss.config.mjs` on its own; nothing goes in the Astro config.

### CSS import order

Import order matters. In the base layout, load the layer declaration
first, then the tokens, then the base entry, then the patterns, then
the component stylesheets for what the site uses, and the site's own
stylesheet last:

```js
import "@half-built/css/layers";
import "@half-built/css/tokens";
import "@half-built/css";
import "@half-built/css/patterns.css";
import "@half-built/css/code.css";
import "@half-built/css/plate-modal.css";
import "@half-built/css/path-player.css";
import "@half-built/css/lightbox.css";
import "@half-built/css/popout.css";
import "@half-built/css/toc.css";
import "@half-built/css/prose.css";
import "../styles/site.css";
```

The island stylesheets (`plate-modal.css`, `lightbox.css`,
`path-player.css`, `popout.css`, `toc.css`) are needed only where their
island runs, and can load from the page or component that mounts it
instead. The plate-modal family sits in ordered sublayers, so those
three can load in any order. The site's own rules go in the `site`
layer, which `layers.css` already declares last. The
`@half-built/css` README explains the layers.

### A base layout

This is a trimmed copy of the reference site's base layout. It frames
every page with `Shell`, the masthead, and the footer, asks the cookie
question, and mounts every island the reference site mounts. The
`data/site` module stands for the site's own identity and navigation
data, typed with the view-models in `components/models.ts`.

```astro
---
import "@half-built/css/layers";
import "@half-built/css/tokens";
import "@half-built/css";
import "@half-built/css/patterns.css";
import "@half-built/css/code.css";
import "@half-built/css/plate-modal.css";
import "@half-built/css/lightbox.css";
import "@half-built/css/popout.css";
import "@half-built/css/toc.css";
import "@half-built/css/prose.css";
import "../styles/site.css";
import Shell from "@half-built/astro/components/Shell.astro";
import Masthead from "@half-built/astro/components/Masthead.astro";
import Footer from "@half-built/astro/components/Footer.astro";
import ConsentBanner from "@half-built/astro/components/ConsentBanner.astro";
import { formatHeaderDate } from "@half-built/astro/lib/header-date.ts";
import {
  SITE_NAME,
  TAGLINE,
  NAV,
  SOCIALS,
  LEGAL_HOLDER,
  FOOTER_SITEMAP,
  ECOSYSTEM,
  ECOSYSTEM_SELF,
} from "../data/site";

const { title = SITE_NAME } = Astro.props;
---

<Shell
  themeStorageKey="my-theme"
  consentStorageKey="my-consent"
  codeThemeStorageKey="my-code-theme"
>
  <Fragment slot="head">
    <title>{title}</title>
  </Fragment>
  <Masthead
    slot="header"
    siteName={SITE_NAME}
    tagline={TAGLINE}
    nav={NAV}
    socials={SOCIALS}
    dateStr={formatHeaderDate(new Date())}
  />
  <slot />
  <Footer
    slot="footer"
    legalHolder={LEGAL_HOLDER}
    sitemap={FOOTER_SITEMAP}
    ecosystem={ECOSYSTEM}
    ecosystemSelf={ECOSYSTEM_SELF}
  />
  <ConsentBanner slot="footer" storageKey="my-consent" cookiesHref="/cookies/" />
  <Fragment slot="scripts">
    <script>
      import { mountFocusMode } from "@half-built/astro/scripts/focus-mode.ts";
      import { mountLinkTips } from "@half-built/astro/scripts/link-tip.ts";
      import { mountThemeToggle } from "@half-built/astro/scripts/theme-toggle.ts";
      import { mountScrollTop } from "@half-built/astro/scripts/scroll-top.ts";
      import { mountConsentBanner } from "@half-built/astro/scripts/consent-banner.ts";
      import { mountConsentSettings } from "@half-built/astro/scripts/consent-settings.ts";
      import { mountRangeFill } from "@half-built/astro/scripts/range-fill.ts";
      import { mountYouTubeEmbeds } from "@half-built/astro/scripts/youtube-embed.ts";
      import { mountCodeIslands } from "@half-built/astro/scripts/code-island.ts";
      import { mountPrintLinks } from "@half-built/astro/scripts/print-links.ts";
      import { mountLightbox } from "@half-built/astro/scripts/lightbox.ts";
      import { mountPopouts } from "@half-built/astro/scripts/popout.ts";
      import { mountPlateFrames } from "@half-built/astro/scripts/plate-frame.ts";
      import { mountToc } from "@half-built/astro/scripts/toc.ts";
      import { mountEcosystem } from "@half-built/astro/scripts/ecosystem.ts";

      mountFocusMode(document.documentElement);
      mountLinkTips(document);
      mountThemeToggle(document, { storageKey: "my-theme" });
      mountScrollTop(document);
      mountConsentBanner(document);
      mountConsentSettings(document);
      mountRangeFill(document);
      mountYouTubeEmbeds(document);
      mountCodeIslands(document, { codeTheme: { storageKey: "my-code-theme" } });
      mountPrintLinks(document);
      mountLightbox(document);
      mountPopouts(document);
      mountPlateFrames(document);
      mountToc(document);
      void mountEcosystem(document, {
        endpoint: "https://example.com/ecosystem.json",
        selfKey: "my-site",
      }).catch(() => {});
    </script>
  </Fragment>
</Shell>
```

The theme key passed to `Shell` and to `mountThemeToggle` must be the
same string, and so must the consent key passed to `Shell` and to
`ConsentBanner`, and the code theme key passed to `Shell` and to
`mountCodeIslands`. Each mount is a no-op on a page that has nothing for
it, so one script in the layout serves every page. Leave out the
`mountEcosystem` call if the site has no ecosystem document; the
footer then shows its `ecosystem` prop as given.

### Islands that mount themselves

Three components carry their own `<script>` and need no mount call:
`SiteHeader` (mounts `mountSiteHeader`), `SmartImage` (mounts
`mountImageLoading`), and `Subscribe` (mounts `mountSubscribe`). Every
content component that shows an image renders `SmartImage`, so the
loading state comes along with it. `Footer` carries a small inline
script that closes its collapsible groups on phones before paint, and
reopens them all when the window widens past the phone breakpoint.
Every other island is mounted by the site, as in the layout above.

## Layout components

Everything under `@half-built/astro/components/`. Components take site
data as typed props; the view-model types (`PostCardModel`,
`AuthorModel`, `PostRef`, `LinkListItem`, `NavItem`, `SocialItem`,
`SitemapLink`, `SitemapGroup`, `EcosystemEntry`) are exported from
`components/models.ts`. A prop marked required in the tables has no
default. Every `class` prop lands on the component's root element.

### Shell

`components/Shell.astro` is the page frame: the `<html>`, the head, a
skip link, the content wrapper, and the scroll-to-top button.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `themeStorageKey` | `string` | required | The local storage key of the reader's theme choice. An inline head script reads it before paint and sets `data-theme="dark"` on `<html>` for a stored dark choice, or for no choice and a dark system preference. |
| `lang` | `string` | `"en"` | The `<html lang>`. |
| `skipLabel` | `string` | `"Skip to content"` | The skip link's text. |
| `scrollTopLabel` | `string` | `"Scroll to top"` | The scroll-to-top button's accessible name. |
| `consentStorageKey` | `string` | none | The consent storage key. Set, Shell's one pre-paint head script also stamps `data-consent-state` on `<html>` before paint (see [Consent module](#consent-module)). Left out, nothing about consent runs. |
| `consentVersion` | `number` | `1` | Must match `ConsentBanner`'s `version`. |
| `codeThemeStorageKey` | `string` | none | The code block's light or dark choice. Set, Shell's one pre-paint head script also stamps `data-code-theme="light"` on `<html>` before paint for a stored light choice. Left out, code blocks start dark on every page. The same key as `mountCodeIslands`' `codeTheme.storageKey`. |

| Slot | Where it renders |
|---|---|
| `head` | Inside `<head>`, after the stamps: the title, meta tags, links. |
| `header` | First in the page, after the skip link. |
| default | Inside `#primary-content`, the skip link's target. |
| `footer` | After the content. |
| `scripts` | Last in `<body>`. |

The skip link targets `#primary-content` and the scroll-to-top button
is `#scroll-to-top`; `mountScrollTop` shows it once `#masthead` leaves
the viewport. Meta, Open Graph, and canonical tags are the site's to
write in the `head` slot.

### SiteHeader (Masthead)

`components/SiteHeader.astro`, also exported as
`components/Masthead.astro`, is the three-band masthead: a top band
with the date box, the theme toggle, and the social links; the brand
band with the site name and tagline; and the nav band with the
primary menu, the phone theme toggle, and search. It mounts
`mountSiteHeader` itself.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `siteName` | `string` | required | The site name, linked home. The fallback when the `title` slot is empty. |
| `tagline` | `string` | required | The line under the name, in a boxed label. |
| `nav` | `NavItem[]` | required | The primary menu. The item whose `href` matches the current path gets `aria-current="page"`; `/` also matches `/page/N/`. |
| `socials` | `SocialItem[]` | required | Icon links in the top band. `icon` is inline SVG markup the site supplies; `label` is the screen-reader text. |
| `dateStr` | `string` | required | The date box's build-time text. `formatHeaderDate(new Date())` matches what the island writes on load. |
| `isHome` | `boolean` | `false` | Renders the site name as an `<h1>` instead of a `<p>`. |
| `searchAction` | `string \| false` | `"/search/"` | The search form's action. `false` renders no search block at all (no button, flyout, or form); the phone theme toggle stays. |
| `searchParam` | `string` | `"s"` | The search field's `name`. |
| `searchLabels` | `{ prompt?, placeholder?, submit? }` | `"Search for:"`, `"Search …"`, `"Search"` | The field's hidden label, its placeholder, and the submit button's text. |

| Slot | What it replaces |
|---|---|
| `title` | The site name's text inside the home link. |
| `band-top` | The whole top band's content. |
| `band-brand` | The whole brand band's content. |
| `band-nav` | The whole nav band's content. |

The `title` slot replaces the site name's text while keeping the
package's centering, boxed tagline, and h1/p choice:

```astro
<Masthead siteName="Sample Site" ...>
  <span slot="title" class="wordmark">Sample <em>Site</em></span>
</Masthead>
```

The span's own class carries any font change. `siteName` stays
required and is the fallback when the slot is empty.

A `NavItem` takes an optional `newTab: boolean`. When true the link
renders `target="_blank" rel="noopener"` and a visually hidden
` (opens in a new tab)` inside the link, so the cue reaches screen
readers. Without it the markup is unchanged.

The header wrapper does not form a stacking context, so the open
mobile menu and the search flyout compete at their own rung
(`--z-search-flyout`) and paint over a consumer's fixed layers on
lower rungs. The flyout's behavior is under
[Search flyout](#search-flyout).

### ThemeToggle

`components/ThemeToggle.astro` is the day and night button. The
masthead renders two (one per band); a site can place its own.
`mountThemeToggle` wires it. Its look is the `.mode-toggle` pattern in
`@half-built/css`, shared with the code bar's toggle; it shows the
glyph of the current theme.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `placement` | `"band" \| "phone"` | `"band"` | `"phone"` adds `theme-toggle-phone`, the variant the masthead shows beside search on phones. |
| `label` | `string` | `"Switch to dark mode"` | The server-rendered accessible name; the island replaces it with the label for the current theme. |
| `class` | `string` | none | Extra class. |

### Footer

`components/Footer.astro` is the site footer: the copyright line, the
sitemap groups, and the Ecosystem group.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `legalHolder` | `string` | required | The name after "Copyright © year". |
| `sitemap` | `SitemapGroup[]` | required | The sitemap columns. A group with `collapsible` is a `<details>` that starts closed on phones unless `phoneOpen` is set, and is always open on wider screens. |
| `ecosystem` | `EcosystemEntry[]` | required | The Ecosystem group's entries, rendered at build time. An entry with `href: null` renders unlinked and dimmed. |
| `ecosystemSelf` | `string` | required | The `key` of the entry that is this site; it renders bold, unlinked, with `aria-current="page"`. |
| `ecosystemTitle` | `string` | `"Ecosystem"` | The Ecosystem group's heading. |

| Slot | What it replaces |
|---|---|
| `site-info` | The copyright line. |

A `SitemapLink` takes the same optional `newTab` as a `NavItem`, with
the same markup.

The `ecosystem` and `ecosystemSelf` props are the static baseline that
`mountEcosystem` replaces from a shared document (see
[Ecosystem](#ecosystem)).

A control cluster fixed to the viewport's bottom corner takes no room
in flow, so the page's last lines end underneath it. Set the css
package's `--dock-bottom` token to the room the cluster occupies (its
height, inset, and air) and `Footer` pads its band by that much below
the last link, so the page scrolls far enough to clear the cluster.
The token is `0px` by default and can be set inside the same media
block that pins the cluster.

### TwoColumn

`components/TwoColumn.astro` is the content column with a sidebar.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `mainTag` | `"main" \| "div"` | `"main"` | The main column's element. Pass `"div"` for a demo or nested use where the page already has its own `<main>`. |
| `class` | `string` | none | Extra class. |

| Slot | Where it renders |
|---|---|
| default | The main column. |
| `aside` | After the main column. |

### Widget and LinkListWidget

`components/Widget.astro` is a titled sidebar block,
`section.widget` with the title and a body.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `title` | `string` | required | The heading. |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6` | `2` | The heading's level. |
| `class` | `string` | none | Extra class. |

The default slot is the body. A list in it keeps its markers unless it
wears `.list-plain` (with `role="list"`).

`components/LinkListWidget.astro` is a `Widget` holding a list of
links, each with an optional count after it ("Robots (12)"). It takes
`title`, `headingLevel`, and `class` as `Widget` does, plus
`items: LinkListItem[]` (required): `{ label, href, count?, group? }`.

An item with a `group` folds more links away under its own. A boxed +/-
beside the link opens and closes them, and the link itself still goes to
its `href`. It is a native `<details>`, so it works without script.

| `group` field | Type | Default | What it does |
|---|---|---|---|
| `label` | `string` | required | The toggle's screen-reader name ("2026 months"). |
| `items` | `LinkListItem[]` | required | The links inside, which can hold groups of their own. |
| `open` | `boolean` | `false` | Starts open. |

The links inside step in 16px from the group's own link. Set
`--link-group-indent` in CSS on the widget, or anything above it, to
change the step.

`groupByYear` in `lib/archive.ts` counts posts into the years and months
an archive list needs.

`components/LinkList.astro` is the list alone, without the `Widget`
around it. It takes `items`.

### PostCard

`components/PostCard.astro` is a post's card in an archive grid. Its
props are a `PostCardModel` plus three of its own.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `href` | `string` | required | The post's URL, on the image and the title. |
| `title` | `string` | required | The title. |
| `excerpt` | `string` | required | The card text (see [Derived excerpts](#derived-excerpts)). |
| `author` | `string` | required | The author line. |
| `dateStr` | `string` | required | The date line, formatted by the site (`formatPostDate` fits). |
| `minutes` | `number` | required | The reading time chip's number (`readingTime` fits). |
| `hero` | `ImageMetadata` | required | The card image. An SVG gets empty alt; any other image takes the title as alt. The image link is `aria-hidden`, since the title link goes to the same place. |
| `heroPosition` | `string` | none | The image's `object-position`, set inline. |
| `draft` | `boolean` | `false` | Shows a DRAFT stamp over the image. |
| `badges` | `Badge[]` | none | Corner badges beside the reading time chip (see [CornerBadges](#cornerbadges)). |
| `categories` | `{ name, href }[]` | required | The category links, comma-joined on one line. |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6` | `2` | The title's heading level. |
| `minReadLabel` | `string` | `"min read"` | The text after the minutes. |
| `class` | `string` | none | Extra class on the `<article>`. |

### CategoryCard

`components/CategoryCard.astro` is a category tile: an image with the
category's name in a chip, linked to its archive.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | required | The chip's text. |
| `href` | `string` | required | The link. |
| `image` | `ImageMetadata` | required | The tile image, set as an inline `background-image`. |
| `class` | `string` | none | Extra class. |

### Pagination

`components/Pagination.astro` is an archive's page links: previous,
every page number, next. It renders nothing when `total` is 1 or less.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `current` | `number` | required | The current page, 1-based. |
| `total` | `number` | required | The page count. |
| `base` | `string` | `""` | The archive's root without its trailing slash (`""` for the site root, `"/category/robots"` for a category). Hrefs come from `archivePagePath`: page 1 is `base/`, page N is `base/page/N/`. |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6` | `2` | The hidden heading's level. |
| `labels` | `{ heading?, prev?, next? }` | `"Posts pagination"`, `"Previous"`, `"Next"` | The landmark name and hidden heading, and the arrow links' hidden text. |
| `class` | `string` | none | Extra class. |

### PostNavigation

`components/PostNavigation.astro` links the newer and older posts
under a post. The newer post (`next`) sits on the left and the older
(`prev`) on the right, matching the newest-first order of the
archives. It renders nothing when both are missing.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `prev` | `PostRef` | none | The older post, `{ href, title }`. |
| `next` | `PostRef` | none | The newer post. |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6` | `2` | The hidden heading's level. |
| `labels` | `{ heading?, next?, prev?, nav? }` | `"Post navigation"`, `"Next:"`, `"Previous:"`, `"Posts"` | The hidden heading, the two subtitles, and the landmark name. |
| `class` | `string` | none | Extra class. |

### AuthorBox

`components/AuthorBox.astro` credits the author of a post, typically a
guest's.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | required | The author's name, linked to `url`. |
| `url` | `string` | required | Rendered exactly as given, so a relative path to an about page and an absolute link to another site both work. |
| `bio` | `string` | required | The bio line. |
| `label` | `string` | `"About the author"` | The box's label. |

`name`, `url`, and `bio` are the `AuthorModel` shape. The markup hooks
are `aside.author-box`, `.author-box-label`, `.author-box-name` (the
link), and `.author-box-bio`. The box is a landmark named by its label
and the author's name ("About the author Sam Rivera"), so boxes for
two different authors on one page keep distinct accessible names. Its
ids derive from `name`; a name with no Latin letters or digits falls
back to `author-box-author`, so two such authors on one page would
share ids. Long names and bios wrap inside the box.

A guest post pairs it with the guest badge on the post's card:

```astro
---
import AuthorBox from "@half-built/astro/components/AuthorBox.astro";
---

<AuthorBox name="Sam Rivera" url="https://example.com/" bio="Short bio." />
```

with `badges: [GUEST_BADGE]` in that post's `PostCardModel`
(`GUEST_BADGE` from `@half-built/astro/scripts/core/badges.ts`).

### Toc

`components/Toc.astro` lists a page's sections in one of two forms,
picked with `form`:

- `form="inline"` (the default) is a collapsed "Sections (N)"
  disclosure in normal flow, for jumping to a section. It needs no
  script.
- `form="panel"` is the open list in a rule box, with the label on its
  top rule, for a rail or side column. `mountToc` marks the section the
  reader is in as they scroll.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `items` | `TocItem[]` | required | The sections, `{ id, text, children }`. The component renders nothing for an empty list. |
| `form` | `"inline" \| "panel"` | `"inline"` | Which form to render. |
| `label` | `string` | `"Sections"` | Heads the disclosure and the panel. |
| `navLabel` | `string` | `label` | The navigation landmark's name. |

```astro
---
import Toc from "@half-built/astro/components/Toc.astro";
import { tocFromHeadings } from "@half-built/astro/lib/toc.ts";

const { Content, headings } = await render(post);
---

<article>
  <Toc items={tocFromHeadings(headings)} />
  <Content />
</article>
```

```js
import "@half-built/css/toc.css";
// Only for the panel form:
import { mountToc } from "@half-built/astro/scripts/toc.ts";

mountToc(document);
```

The component renders where it is put and never hides itself. Put the
inline form under the page title, or after a post's hero image; put
the panel in a rail or column:

```astro
<aside class="rail">
  <Toc form="panel" items={items} />
</aside>
<article>
  <h1>{title}</h1>
  <Toc form="inline" navLabel="Sections menu" items={items} />
</article>
```

A page that shows the panel on wide screens and the inline form on
narrow ones renders both, as above, and hides one with its own media
queries. The hooks are the forms' roots: `nav.toc-panel` and
`nav.toc-inline-nav`. Each form is one navigation landmark named
`navLabel`, so when a page carries both, give one of them its own
`navLabel`.

The panel's list scrolls inside the box once it is taller than
`--toc-panel-max-height` (default: the viewport less 6rem). A sticky
rail that fits itself to the viewport can set it to `none` and size
the panel itself: the reference site's rail is a flex column capped
at the viewport, and the panel and its list take `min-height: 0`, so
the list shrinks to whatever the rail's other controls leave.

`tocFromHeadings(headings, { depth })` builds the items from Astro's
`render()` headings (see [Lib](#lib)). A page with hand-built sections
passes `{ id, text, children }` items directly.

In the panel, the current link gets `aria-current="true"`. Inside an
`###`, its `##` gets an accent rule too, without being announced as
current. `mountToc` tracks the first `[data-toc]` on the page (the
panel; pass `{ selector }` for another) and does nothing on a page
with only the inline form. The disclosure is a native `<details>`: its
open state is the reader's. With JavaScript off both forms still work;
the panel just marks nothing.

When to show a TOC, and on which pages, is the consumer's call.

### StatLedger

`components/StatLedger.astro` sets a few figures side by side in one
ruled box, a label over each value.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `items` | `StatLedgerItem[]` | required | `{ label, value, accent? }` per figure. One item may set `accent`. |
| `label` | `string` | none | Names the box for assistive tech. With a label the box is a `<section>`; without one, a `<div>`. |
| `class` | `string` | none | Extra class. |

`StatLedgerItem` is exported from the component file.

```astro
<StatLedger
  label="Sample figures"
  items={[
    { label: "Sample A", value: "1,024 units" },
    { label: "Sample B", value: "512 units" },
    { label: "Ratio", value: "50.0%", accent: true },
  ]}
/>
```

It is a `<dl>` and stacks into one column at phone width.

### Meter

`components/Meter.astro` is a segmented bar with `role="meter"`.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `value` | `number` | required | The value, clamped to `0..max`. A non-finite value reads as empty. |
| `max` | `number` | required | The top of the range. |
| `label` | `string` | required | The meter's accessible name. |
| `segments` | `number` | `10` | The tick count. `0` draws a plain bar with no ticks. |
| `valueText` | `string` | the clamped value of `max`, such as "3 of 10" | `aria-valuetext`. |
| `tickLabels` | `boolean` | `false` | Numbers every segment boundary, ends included, in a scale under the bar. Needs `segments`. |
| `minLabel` | `string` | none | A label under the bar's start, with or without segments. Replaces the 0 when ticks are numbered. |
| `maxLabel` | `string` | none | A label under the bar's end, with or without segments. Replaces the top number when ticks are numbered. |
| `class` | `string` | none | Extra class. |

The ticks divide the bar evenly with none drawn against its right end.
The scale is the `.scale` pattern from `@half-built/css`, rendered
after the bar and `aria-hidden`, since the meter already carries its
value; each label sets `--scale-at` inline.

It sets `--meter-fill` and `--meter-segments` inline; the tooling
html-validate preset allows both. A consumer keeping a local copy of
`htmlvalidate.json` must add `--meter-fill` and `--meter-segments` to
its `no-inline-style` allowlist. See the full list in the
@half-built/tooling README.

### Field

`components/Field.astro` is one labeled form control in the field look
from `@half-built/css/patterns.css`. It renders the label, an optional
hint under it, the control, and an optional error line under the
control, and wires them: the label's `for` names the control, the
hint and error join `aria-describedby` in that order, and an error
sets `aria-invalid="true"`.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `label` | `string` | required | The label's text. |
| `name` | `string` | required | The control's `name`. |
| `type` | `"text" \| "email" \| "number" \| "search" \| "url" \| "tel" \| "password" \| "textarea" \| "select" \| "file" \| "color" \| "range"` | `"text"` | The control. `textarea` and `select` render those elements; the rest are `<input>` types. |
| `id` | `string` | `` `field-${name}` `` | The control's id. Pass one when two fields share a name. |
| `hint` | `string` | none | A line under the label, joined to `aria-describedby`. |
| `error` | `string` | none | A line under the control, joined to `aria-describedby`; sets `aria-invalid="true"`. |
| `required` | `boolean` | `false` | Adds "(required)" to the label and `required` to the control. |
| `segments` | `number` | none | For `range` only: Meter's ticks, placed at the knob's stops. `0` draws a plain bar, as on Meter. |
| `tickLabels` | `boolean` | `false` | For `range` only: numbers every tick from `min` to `max` (the input's own, default 0 and 100) in a scale under the slider. Needs `segments`. |
| `minLabel` | `string` | none | For `range` only: a label under the start, with or without segments. |
| `maxLabel` | `string` | none | For `range` only: a label under the end, with or without segments. |
| `value` | input value | none | A text area's starting text, or an input's value. A select marks its choice with `selected` on an option. |
| `class` | `string` | none | Extra class on the wrapper. |

Every other attribute (`min`, `autocomplete`, `rows`, `style`...)
passes through to the control; `style` is taken as a string. A
select's options go in the default slot.

```astro
<Field label="Email" name="email" type="email" hint="Used only for replies." />
<Field label="Plan" name="plan" type="select">
  <option>Free</option>
  <option>Standard</option>
</Field>
```

A `range` is the slider. With `segments` it sets `--range-segments`
inline (merged with any `style` passed), so a consumer keeping a local
copy of `htmlvalidate.json` adds `--range-segments` to its
`no-inline-style` allowlist; see the full list in the
@half-built/tooling README. The slider's fill needs
`scripts/range-fill.ts`: mount it with `mountRangeFill(document)`.
Without it Firefox still shows the fill and other engines show the bar
and knob with no fill.

### Popout

`components/Popout.astro` puts a short note behind a table cell:
detail worth keeping but not worth a column. It renders a trigger
button and a template holding its slot; `mountPopouts` opens the note.
The mounted island is a document-wide singleton, like the link tips:
`root` only names the document, and triggers anywhere in it share the
one surface.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `label` | `string` | required | Captions the open note and names the trigger for assistive tech (`<trigger>: <label>`, so `Note: <label>` by default). Write it to identify the row. |
| `trigger` | `string` | `"Note"` | The button's text. |
| `class` | `string` | none | Extra class on the button. |

Any other button attribute passes through to the trigger. The default
slot is the note and takes inline markup: links, code, emphasis.

```astro
<Popout label="Sample row · Sample product">
  A short note with a <a href="#">link</a> and <code>code</code>.
</Popout>
```

```js
import "@half-built/css/popout.css";
import { mountPopouts } from "@half-built/astro/scripts/popout.ts";

mountPopouts(document);
```

Above the phone breakpoint the note opens below its trigger (above it
when there is no room below) and stays until Escape, the close box, a
press outside, or another trigger. It also closes by itself when its
trigger scrolls out of view or when keyboard focus leaves it.
Shift+Tab off its first stop returns to the trigger; Tab off its last
stop moves on to whatever follows the trigger. On a wide touch device
a drag that starts outside the note closes it. At phone width it opens
as a modal bottom sheet that closes on the close box, Escape or Back,
a tap on the backdrop, or a downward swipe. One note is open at a
time. With JavaScript off the trigger does nothing.

A resize or rotation that crosses the phone breakpoint, in either
direction, closes an open note instead of turning the box into a sheet
or the sheet into a box. The reader reopens it and it opens in the
mode for the new width. Focus is not moved back to the trigger, which
may have scrolled away in the new layout. Resizes that stay on one side
of the breakpoint keep the note open: the box re-places itself, and
the sheet rides out the URL bar collapsing and the keyboard opening.

Not covered yet: structured content (lists, sub-tables, images),
triggers on chart marks, and hover previews.

### Subscribe

`components/Subscribe.astro` is a mailing-list sign-up block: a title,
a blurb, an email field joined to a submit button, a fine-print line,
and a status line. It mounts `mountSubscribe` itself.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `action` | `string` | required | The form's `action`, the list provider's sign-up endpoint. |
| `variant` | `"sidebar" \| "post" \| "page"` | `"post"` | Adds `subscribe-<variant>` and picks the default copy below. |
| `headingLevel` | `2 \| 3 \| 4 \| 5 \| 6` | `2` | The title's heading level. |
| `publicUrl` | `string` | none | The provider's public sign-up page. When set, the failure line ends "or sign up at <url>." |
| `placeholder` | `string` | `"you@somewhere.tld"` | The email field's placeholder. |
| `buttonLabel` | `string` | `"Subscribe"` | The submit button's text. |
| `messages` | `{ invalid?, pending?, sent?, failed? }` | the island's lines | Replaces any of the four status lines. They ride the form as `data-messages`, so the self-mounting script picks them up per form. |
| `class` | `string` | none | Extra class. |

| Slot | Default content |
|---|---|
| `title` | "Plenty more where this came from" for `post`; "Join the Mailing List" otherwise. |
| `blurb` | "An email when something new goes up." for `sidebar`; for `post` and `page`, "If you want to hear when a new post or project goes up, leave an email and I'll send a note. No schedule, no spam." |
| `fine-print` | "Double opt-in. Every email has an unsubscribe link.", with "unsubscribe link" linking `/policies/mailing-list/`. |

The default copy is the reference consumer's. The `post` and `page`
blurb is written in the first person, and the default fine print
links `/policies/mailing-list/`, a page the site may not have. Fill
the `blurb` and `fine-print` slots with the site's own copy and links.

The form posts `email` and a hidden `embed=1`, the shape of
Buttondown's embed-subscribe endpoint, and works with JavaScript off:
the browser posts and the provider's own redirect takes over. With
the island, the submit goes through `fetch` and the outcome is written
to the status line (`role="status"`), so the reader stays on the page.
A response the script cannot finish in place (a provider's captcha
page, an error page) falls back to a native form submit. The default
status lines are "That doesn't look like an email address.",
"Sending...", "Check your inbox. Nothing arrives until you click the
confirmation link.", and "Couldn't reach the list. Try again in a
minute."

### ConsentBanner

`components/ConsentBanner.astro` asks once, with "Essential only" and
"All cookies" as equal choices, and links to the consumer's cookies
page. Mount it in `Shell`'s `footer` slot after the `Footer`, give
`Shell` the same `consentStorageKey`, and mount the island:

```astro
<Shell themeStorageKey="my-theme" consentStorageKey="my-consent">
  ...
  <Footer slot="footer" ... />
  <ConsentBanner slot="footer" storageKey="my-consent" cookiesHref="/cookies/" />
  <Fragment slot="scripts">
    <script>
      import { mountConsentBanner } from "@half-built/astro/scripts/consent-banner.ts";
      mountConsentBanner(document);
    </script>
  </Fragment>
</Shell>
```

| Prop | Type | Default | What it does |
|---|---|---|---|
| `storageKey` | `string` | required | The consent storage key; the same string as `Shell`'s `consentStorageKey`. |
| `cookiesHref` | `string` | required | The cookies page, linked from the body and the confirmation. |
| `version` | `number` | `1` | Must match `Shell`'s `consentVersion`. Bumping it asks everyone again. |
| `title` | `string` | `"Half-Built Cookies"` | The banner's title. The default is the reference consumer's brand; replace it. |
| `body` | `string` | `"This site uses a few essential cookies to work. Other cookies only load if you allow them."` | The question. |
| `linkLabel` | `string` | `"View cookies"` | The cookies page link's text. |
| `essentialLabel` | `string` | `"Essential only"` | The essential button. |
| `allLabel` | `string` | `"All cookies"` | The all-cookies button. |
| `essentialDone` | `string` | `"You've chosen essential cookies only."` | The confirmation after essential. |
| `allDone` | `string` | `"You've allowed all cookies."` | The confirmation after all. |
| `changeLead` | `string` | `"You can"` | The confirmation's second sentence, before the link. |
| `changeLabel` | `string` | `"change your cookie settings"` | The link to the cookies page. |
| `changeTail` | `string` | `"at any time."` | After the link. |
| `hideLabel` | `string` | `"Hide cookie message"` | The confirmation's Hide button. |
| `skipLabel` | `string` | `"Skip to cookie choices"` | The skip link the island adds while the banner is open. |

It is sticky at the viewport bottom and settles below the footer at
the end of the page. While it shows, `--consent-h` on `<html>` holds
its height: the css package's `scroll-padding-bottom` and
`a.scroll-top` read it, and a consumer's own bottom-docked controls
should add it to their offset (see the css README, Bottom-docked
controls). It renders hidden and appears only while the question is
unanswered and the browser sends no Global Privacy Control. While it
is open, a "Skip to cookie choices" link leads the tab order. After a
choice the banner's status region (`role="status"`, visually hidden,
in the page from the moment the banner shows) announces it, and the
confirmation takes focus and closes on
the reader's next move: a click outside, Tab moving focus out of it,
Escape, or its Hide button, never a timer. Any element with `data-consent-open` reopens the
question.

### ConsentSettings

`components/ConsentSettings.astro` is the control for a site's
cookies page: "Allow additional cookies" or "Essential only", and a
save button. Give it the banner's `storageKey` (and `version`) and
mount `mountConsentSettings` from `scripts/consent-settings.ts`.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `storageKey` | `string` | required | The banner's storage key. |
| `version` | `number` | `1` | The banner's version. |
| `legend` | `string` | `"Additional cookies"` | The fieldset's legend. |
| `onLabel` | `string` | `"Allow additional cookies"` | The "all" radio. |
| `offLabel` | `string` | `"Essential only"` | The "essential" radio. |
| `saveLabel` | `string` | `"Save cookie settings"` | The save button. |
| `savedLine` | `string` | `"Your cookie settings were saved."` | Announced after a save. |
| `gpcLine` | `string` | `"Your browser is sending Global Privacy Control, so additional cookies are off unless you turn them on here."` | Shown under Global Privacy Control. |
| `noScriptLine` | `string` | `"The cookie settings need JavaScript. Without it, only essential cookies are used."` | Shown when JavaScript is off. |

It saves through the same consent module as the banner, so the stamp,
`consentchange` and an open banner agree, and it follows changes made
elsewhere. Under Global Privacy Control it shows `gpcLine` and still
lets the reader choose additional cookies. The form renders hidden and
the island shows it, so without JavaScript the page shows
`noScriptLine` instead of a form that cannot save. A second save
announces the saved line again, and a choice made in another tab
updates the radios. Its radios wear the `.choice` pattern from
`@half-built/css/patterns.css`.

### SmartImage

`components/SmartImage.astro` renders one image through Astro's
`Image`, inside a `<span class="img-frame">`, and mounts
`mountImageLoading` itself (see
[Image loading state](#image-loading-state)). GIF and SVG sources pass
through untransformed as a plain `<img>`.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | required | The image. |
| `alt` | `string` | required | The alt text. |
| `widths` | `number[]` | none | Responsive widths. Without them the image renders once at its own width. |
| `sizes` | `string` | none | The `sizes` attribute for `widths`. |
| `loading` | `"lazy" \| "eager"` | `"lazy"` | The loading hint. |
| `fetchpriority` | `"high"` | none | For a hero image. |
| `style` | `string` | none | Inline style on the image. |
| `class` | `string` | none | Class on the image. |

### LightboxLink

`components/LightboxLink.astro` wraps an image in the link the
lightbox opens. It has two forms.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | required in the image form | The image. The link points at a webp of it at `width` (capped at the image's own width) and carries the original in `data-lb-original`. GIF and SVG link themselves. |
| `width` | `number` | required in the image form | The width of the largest rendition the page shows. |
| `href` | `string` | required in the plain form | The link target, used as given. |
| `w`, `h` | `number` | required in the plain form | The image's natural size, for the viewer. |
| `original` | `string` | none | Plain form only: the full-size original, carried in `data-lb-original`. |
| `caption` | `string` | `""` | The viewer's caption; also ends the link's accessible name ("View full-size image: <caption>"). |
| `class` | `string` | none | Extra class. |

Any other anchor attribute passes through. The default slot is the
link's content, normally a `SmartImage`. The content components
(`BlogImage`, `GalleryImage`, `MediaText`, `Step`) use the image form.
See [Lightbox](#lightbox) for why the original stays out of the
`href`.

### CornerBadges

`components/CornerBadges.astro` pins chips to an image's lower-right
corner. It takes its chips as data.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `badges` | `Badge[]` | `[]` | The chips, in order. Renders nothing for an empty list. |
| `class` | `string` | none | Extra class. |

A `Badge` (from `scripts/core/badges.ts`) has a `key` (rendered as the
`badge-<key>` class, the styling hook), a `label`, and an `icon` name
from the registry. The three house conventions ship as `GENAI_BADGE`
("AI Art", a generated image), `DEMO_BADGE` ("Demo", an interactive
demo), and `GUEST_BADGE` ("Guest", a post by a guest author rather
than the site's owner; the site decides who counts as a guest). A
site's view-model lists the badges a post carries, in order, and can
add its own without a package change. `PostCardModel.badges` carries
them to the card. The content components (`BlogImage`, `GalleryImage`,
`MediaText`) take the same `badges` array, for example
`badges={[GENAI_BADGE]}` with `GENAI_BADGE` imported from
`@half-built/astro/scripts/core/badges.ts`.

### Icon

Every glyph the package draws comes from one registry,
`scripts/core/icons.ts`, derived from Lucide (https://lucide.dev), ISC
license; see `ICONS-LICENSE`. Templates render one through
`components/Icon.astro`:

```astro
<Icon name="search" size={14} />
```

| Prop | Type | Default | What it does |
|---|---|---|---|
| `name` | `IconName` | required | A registry key: `x`, `play`, `sparkles`, `pause`, `rotate-ccw`, `chevron-left`, `arrow-left`, `arrow-right`, `chevron-right`, `chevron-up`, `sun`, `moon`, `search`, `clock`, `user`, `calendar`, `circle`, `maximize-2`. |
| `size` | `number \| string` | `"1em"` | A CSS length or pixel count. `1em` tracks the parent's font size. |
| `strokeWidth` | `number` | `2.5` | The stroke width. |
| `class` | `string` | none | Lands on the svg. |

The icon is decorative by contract (aria-hidden, pointer-events none),
so the accessible name belongs to the button or link around it. The
svg arrives through `set:html` and carries no scoped-style attribute;
style it from the parent with `:global(svg)`. Client scripts take the
`ICON_*` strings from the same file. Add a glyph to the registry,
never as inline `<svg>` in a component; a test enforces that.

## Content components

Everything under `@half-built/astro/content/`: the blocks a post or
page body uses, written for MDX.

### BlogImage

`content/BlogImage.astro` is one image in the column, linked to the
lightbox, with an optional caption.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | required | The image. Renditions at 495, 990, and up to 1980 wide. |
| `alt` | `string` | `""` | The alt text. |
| `caption` | `string` | none | A caption under the image; also the lightbox caption (the alt text stands in without one). |
| `frameless` | `boolean` | `false` | Adds `blog-image-frameless`: no frame around the image. |
| `narrow` | `boolean` | `false` | Adds `blog-image-narrow`: half the column, with matching `sizes`. |
| `badges` | `Badge[]` | `[]` | Corner badges. |
| `class` | `string` | none | Extra class on the `<figure>`. |

### Gallery and GalleryImage

`content/Gallery.astro` is a bracket-framed grid of images. Its
`GalleryImage` children form one lightbox set, with previous and next
buttons, thumbnails, and the arrow keys.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `columns` | `number` | `3` | The column count, set inline as `--gallery-cols`. |
| `caption` | `string` | none | A caption under the grid. |
| `class` | `string` | none | Extra class on the `<figure>`. |

| Slot | Where it renders |
|---|---|
| default | The grid: `GalleryImage`s, or `YouTubeEmbed`s. |
| `caption` | A rich caption under the grid; it wins over the `caption` prop. |

`content/GalleryImage.astro` is one plate in the grid.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | required | The image. Renditions at 320 and 640 wide. |
| `alt` | `string` | `""` | The alt text. |
| `caption` | `string` | none | A caption under the plate; also the lightbox caption. |
| `badges` | `Badge[]` | `[]` | Corner badges. |
| `class` | `string` | none | Extra class. |

### MediaText

`content/MediaText.astro` sets an image beside text.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | required | The image. Renditions at 480 and 960 wide. |
| `alt` | `string` | `""` | The alt text and the lightbox caption. |
| `mediaSide` | `"left" \| "right"` | `"left"` | Which side the image sits on. |
| `natural` | `boolean` | `false` | Renders the image at its natural size, with no responsive widths. |
| `badges` | `Badge[]` | `[]` | Corner badges. |
| `class` | `string` | none | Extra class. |

The default slot is the text.

### Walkthrough and Step

`content/Walkthrough.astro` is an ordered list of steps; its photos
form one lightbox set.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `numbered` | `boolean` | `false` | Shows step numbers. |
| `class` | `string` | none | Extra class. |

The default slot takes `Step`s.

`content/Step.astro` is one step: a photo or a row of photos beside
its text. Pass exactly one of `src` or a non-empty `images`; anything
else fails the build.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `src` | `ImageMetadata` | one of `src` or `images` | A single photo. |
| `alt` | `string` | `""` | The single photo's alt text. |
| `images` | `{ src, alt? }[]` | one of `src` or `images` | Several photos. |
| `class` | `string` | none | Extra class. |

The default slot is the step's text.

### Button

`content/Button.astro` renders the `.press-box` button pattern as a
`<button>`, or as a link when `href` is set.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `variant` | `"plain" \| "shaded" \| "accent-1" \| "accent-2"` | `"plain"` | The press-box variant. |
| `size` | `"md" \| "lg"` | `"md"` | The size. |
| `href` | `string` | none | Renders an `<a>` instead of a `<button>`. |
| `type` | `"button" \| "submit"` | `"button"` | The button's type. |
| `class` | `string` | none | Extra class. |

Any other attribute (`data-*`, `aria-*`, `id`, `disabled`) passes
through. `disabled` only disables a `<button>`: a link has no disabled
state, so a control that can be disabled leaves `href` off. The
default slot is the label.

### Callout

`content/Callout.astro` is a boxed note with its label straddling the
top rule. It is `role="note"`, not an `<aside>`, so repeated callouts
do not create landmarks that need unique names.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `type` | `"note" \| "info" \| "tip" \| "success" \| "warning" \| "error"` | `"note"` | Adds `callout-<type>`. |
| `title` | `string` | `type` | The label. |
| `class` | `string` | none | Extra class. |

The default slot is the body.

### CodeBlock

`content/CodeBlock.astro` wraps a fenced code block to name its file.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `filename` | `string` | none | Carried as `data-code-filename`; `mountCodeIslands` shows it in the block's header bar beside the language. |
| `class` | `string` | none | Extra class. |

The default slot is the fenced block.

### Group

`content/Group.astro` puts its children in a rule box. It takes only
`class`; the default slot is the content.

### Quote

`content/Quote.astro` is a `<blockquote>` with an optional
attribution line ("~ by, when").

| Prop | Type | Default | What it does |
|---|---|---|---|
| `by` | `string` | none | Who said it. |
| `when` | `string` | none | When. |
| `class` | `string` | none | Extra class. |

The default slot is the quotation.

### Spacer

`content/Spacer.astro` is vertical space, `aria-hidden`.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `size` | `number` | `40` | The height in px, set inline. |
| `class` | `string` | none | Extra class. |

### Palette

`content/Palette.astro` is a table of color swatches.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `entries` | `{ role, hex?, token?, note? }[]` | required | One row per color: the role, its hex or token, and what it is used for. |
| `label` | `string` | `"Palette"` | Names the table's scroll box. |
| `class` | `string` | none | Extra class. |

An entry may carry `token` (a custom property name) instead of `hex`:
the swatch then paints `var(token)` and follows the live cascade with
no script, and the hex cell renders empty with a `data-token-hex`
attribute for a consumer script to fill from computed styles. Entries
with `hex` render the hex. The swatch color is an inline
`background-color`. The table's scroll box is a keyboard tab stop named
by `label`, since the table scrolls sideways below the column's width.

### EditorNote

`content/EditorNote.astro` is a reminder block for content that must
not ship.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `title` | `string` | none | Labeled "Editor's Note: <title>"; "Editor's Note" without one. |
| `shown` | `boolean` | `import.meta.env.MODE === "development"` | Whether it renders. |
| `class` | `string` | none | Extra class. |

By default it renders only when the consuming build runs in dev mode,
and a deploy build emits nothing for it. A consumer with a wider
preview concept (a draft-preview build, for example) passes its own
gate through `shown`; the component reads no consumer config itself.

### ExcerptStart

`content/ExcerptStart.astro` renders nothing and takes no props. On its
own line in a post, it moves the start of the derived card text to the
paragraph after it, for a post that opens on a TL;DR or an aside. See
[Derived excerpts](#derived-excerpts).

### PostLink and WhenPublished

`content/PostLink.astro` links to a post by slug and resolves the href
at build time through `postPath`, so a re-dated post does not strand
the links pointing at it.

| Prop | Type | Default | What it does |
|---|---|---|---|
| `slug` | `string` | required | The target post's slug. An unknown slug fails the build. |
| `posts` | `Linkable[]` | required | The consumer's whole collection, drafts included. |
| `showDrafts` | `boolean` | `false` | The consumer's draft gate. |
| `tip` | `string` | none | Carried as `data-tooltip` for the link tips. |
| `class` | `string` | none | Extra class on the link. |

While the target is hidden (a draft, with the draft gate off) it
renders its slot's text alone, with no element and no styling, and
becomes a link on its own when the post ships. A hidden `PostLink`
drops `tip` and `class`. That makes it the right tool for a draft's
name in published prose.

`content/WhenPublished.astro` renders its children only when the post
at `slug` is visible. Use it when a whole phrase only makes sense once
the post exists ("its own post", "see it here").

| Prop | Type | Default | What it does |
|---|---|---|---|
| `slug` | `string` | required | The target post's slug. An unknown slug fails the build. |
| `posts` | `ForwardLinkable[]` | required | The consumer's whole collection, drafts included. |
| `showDrafts` | `boolean` | `false` | The consumer's draft gate. |

| Slot | When it renders |
|---|---|
| default | While the target is visible. |
| `fallback` | While the target is hidden. |

```mdx
<WhenPublished slug="my-draft">
  It has <PostLink slug="my-draft">its own post</PostLink> now.
  <Fragment slot="fallback">A post on it is coming.</Fragment>
</WhenPublished>
```

Both take the full collection, drafts included, so an unknown slug
can throw instead of hiding as "still a draft". `showDrafts` defaults
to false, so a preview build must pass its own draft gate through to
`PostLink` to keep draft links live. A consumer wraps each in a
one-line site component that injects `getCollection` and its own gate.
The resolvers (`postLinkHref`, `resolvePostHref`, `forwardLinkVisible`)
live in `lib/drafts.ts` for consumers that want the logic without the
components.

### YouTubeEmbed

`content/YouTubeEmbed.astro` shows one YouTube video and loads nothing
from Google until the reader allows all cookies (see
[Consent module](#consent-module)).

```astro
<YouTubeEmbed id="dQw4w9WgXcQ" title="What the clip shows" caption="..." aspect="9:16" />
```

| Prop | Type | Default | What it does |
|---|---|---|---|
| `id` | `string` | required | The video id. A bad id fails the build with a message naming it. |
| `title` | `string` | required | Names the play button and the player. A blank title fails the build. |
| `caption` | `string` | none | A caption under the video. |
| `aspect` | `string` | `"16:9"` | Any positive `"W:H"`. The box takes that shape before anything loads; a bad value fails the build. A vertical video sizes to its content. |
| `house` | `ImageMetadata` | none | The site's image for the essential-only state. Without it a Lucide play glyph stands in. |
| `cookiesHref` | `string` | `"#consent-banner"` | Where the cookie-settings link goes with JavaScript off. Pass the cookies page. |
| `houseLead` | `string` | `"Video on YouTube."` | The essential-state line's first sentence. |
| `changeLead` | `string` | `"Change your"` | Before the settings link. |
| `consentLabel` | `string` | `"cookie settings"` | The settings link's text. |
| `changeTail` | `string` | `"to watch it here, or"` | After the settings link. |
| `watchLabel` | `string` | `"watch on YouTube"` | The link out to the watch page. |
| `enlargeLabel` | `string` | `"Enlarge video:"` | The corner box's accessible name, before the title. |
| `class` | `string` | none | Extra class. |

- Essential only (or unanswered): the house image and "Video on
  YouTube. Change your cookie settings to watch it here, or watch on
  YouTube". The settings link reopens the consent banner; `cookiesHref`
  makes it reach the cookies page with JavaScript off. The YouTube link
  is a plain link to the watch page in a new tab.
- All cookies: the thumbnail from `i.ytimg.com` and a play button.
  Pressing play loads `youtube-nocookie.com/embed/<id>?autoplay=1`;
  the press is the engagement, and nothing else ever plays. Going back
  to essential removes the thumbnail and the player.
- The spot is a plate frame. Once a poster is up its corner box pops
  it onto the plate modal, and pressing play there plays it large.
- Several spots go in `Gallery`; the lightbox only collects image
  links, so its arrows skip them.

Mount the island once per page:

```ts
import { mountYouTubeEmbeds } from "@half-built/astro/scripts/youtube-embed.ts";
mountYouTubeEmbeds(document);
```

`mountYouTubeEmbeds` takes `playLabel` (default `"Play video: "`); the
play button's accessible name is that plus the video title. It mounts
the plate frame inside each spot itself. Plate frames are claimed per
frame, so a site-wide `mountPlateFrames(document)` can run beside it.

The box's shape rides `--yt-aspect` inline; the tooling html-validate
preset allows it, and a consumer keeping a local copy of
`htmlvalidate.json` must add it to its `no-inline-style` allowlist. See the full list in the
@half-built/tooling README.

## Islands

Everything under `@half-built/astro/scripts/`: client scripts that add
behavior to the components' server-rendered markup. Import them from a
`<script>` in a layout or page.

### The island contract

A mount function takes a root (`document`, or an element to scope it)
and optional options, and returns a handle with `destroy()`, which
removes what it added. Mounting twice is safe: each island claims the
elements it wires with a `data-island-<name>` attribute, and a second
mount skips claimed elements. Every option has a default; the
selectors default to the classes the package's components render.
Two exceptions are noted in the table: `mountEcosystem` is async and
returns nothing, and `mountPlateFrames` takes no options.

### Mount functions

| Function | Module | Options (default) | What it does |
|---|---|---|---|
| `mountCodeIslands` | `scripts/code-island.ts` | `selector` (`".prose pre.astro-code"`), `copy` (`{ copy: "COPY", copied: "COPIED", failed: "FAILED" }`), `resetMs` (`1500`), `codeTheme` (`{ storageKey, labels }`; no key, labels `{ dark: "Switch code to light", light: "Switch code to dark" }`) | Adds a header bar above each highlighted block: the `CodeBlock` filename and the language, a copy button whose label resets after `resetMs`, and a sun and moon toggle that flips every block between dark and light (`data-code-theme` on `<html>`), stored under `codeTheme.storageKey`, the same key as `Shell`'s `codeThemeStorageKey`, and followed across tabs and Back. Without a key it flips for the page only. |
| `mountConsentBanner` | `scripts/consent-banner.ts` | `pageId` (`"page"`, the element the skip link is prepended into, `Shell`'s `#page`), `mainId` (`"primary-content"`, where focus goes when the confirmation closes by key or button) | Drives `ConsentBanner`. |
| `mountConsentSettings` | `scripts/consent-settings.ts` | none | Drives every `ConsentSettings` form. |
| `mountEcosystem` | `scripts/ecosystem.ts` | `endpoint` (required), `selfKey` (required), `limit` (`6`), `retryDelaysMs` (`[400, 1200]`), `cacheKey` (`"half-built-ecosystem"`) | Async, returns a promise and no handle, and has no double-mount guard. Fills the footer's Ecosystem group from a shared document. See [Ecosystem](#ecosystem). |
| `mountFocusMode` | `scripts/focus-mode.ts` | `target` (`window`, listened on in the capture phase) | Stamps `data-focus="keyboard"` or `"pointer"` on the root element (`<html>` for a document), so `patterns.css` can tell a click in a field from a Tab. Typing in a text field keeps the pointer stamp; Tab always means keyboard. |
| `mountImageLoading` | `scripts/image-loading.ts` | none | Mounted by `SmartImage`. See [Image loading state](#image-loading-state). |
| `mountLightbox` | `scripts/lightbox.ts` | `selector` (`"a.lightbox-link"`), `groupSelector` (`".gallery-plates, .walkthrough"`), `labels` (see [Lightbox](#lightbox)) | Opens lightbox links in the full-window viewer. |
| `mountLinkTips` | `scripts/link-tip.ts` | `selector` (`'a[href^="http"], a[data-tooltip]'`), `edge` (`12`, px from the viewport edges) | One measured tooltip for matching links, showing `data-tooltip` or else the href. Containers steer it with `data-tip-place="below"` and `data-tip-align="end"`. On a touch device it attaches nothing. A document-wide singleton. |
| `mountPlateFrames` | `scripts/plate-frame.ts` | none | See [Plate frame](#plate-frame). |
| `mountPopouts` | `scripts/popout.ts` | `selector` (`".popout-trigger"`), `edge` (`30`, px from the viewport edges for the anchored note), `closeLabel` (`"Close"`) | Opens `Popout` notes. A document-wide singleton. See [Popout](#popout). |
| `mountPrintLinks` | `scripts/print-links.ts` | `selector` (`'a[href^="http"]'`), `skipWithin` (`".site-header, .site-footer"`) | For print only: gives a link to another site `data-print-href`, its address trimmed to the domain and path, which `print.css` in `@half-built/css` prints after the link; marks same-site links, links whose text already is their address, and links inside `skipWithin` `data-print-skip`, which print none. Changes nothing on screen. |
| `mountRangeFill` | `scripts/range-fill.ts` | `selector` (`"input.field-range"`) | Keeps `--range-fill` at the slider value's share of `min..max`, for engines with no native fill. |
| `mountScrollTop` | `scripts/scroll-top.ts` | `buttonId` (`"scroll-to-top"`), `watchId` (`"masthead"`) | Shows `Shell`'s scroll-to-top button once the watched element leaves the viewport. |
| `mountSiteHeader` | `scripts/site-header.ts` | `dateId` (`"header-date"`), `menuButton` (`".menu-toggle"`), `menuId` (`"primary-menu"`), `searchButton` (`".navigation-search-icon"`), `searchWrap` (`".navigation-search-wrap"`), `searchField` (`".search-field"`), `formatDate` (`formatHeaderDate`) | Mounted by `SiteHeader`. Refreshes the date box, toggles the phone menu, and drives the search flyout. |
| `mountSubscribe` | `scripts/subscribe.ts` | `selector` (`".subscribe-form"`), `messages` (the four status lines, plus `failedAt(failed, url)`, which composes the failure line when the form has a `publicUrl`) | Mounted by `Subscribe`. A form's own `messages` prop wins over these. |
| `mountThemeToggle` | `scripts/theme-toggle.ts` | `storageKey` (none), `selector` (`".theme-toggle"`), `labels` (`{ light: "Switch to dark mode", dark: "Switch to light mode" }`), `doc` (the root's document), `storage` (the window's `localStorage`) | Flips `data-theme` on `<html>` and stores the choice under `storageKey`, the same key as `Shell`'s `themeStorageKey`. A choice made in another tab, or on a page Back returns from, is taken up too. Without a key the toggle still works but forgets on reload. |
| `mountModeToggle` | `scripts/core/mode-toggle.ts` | a `ModeSpec` (`attribute`, `on`, `off`, `claim`) and `selector`, `labels`, `storageKey`, `doc`, `storage` | The two-mode toggle behind `mountThemeToggle` and the code bar's toggle: one attribute on `<html>`, its absence the other mode, the choice stored under the key and followed across tabs and Back. For a consumer's own two-mode switch. |
| `mountToc` | `scripts/toc.ts` | `selector` (`"[data-toc]"`) | Marks the current section in the panel `Toc`. See [Toc](#toc). |
| `mountYouTubeEmbeds` | `scripts/youtube-embed.ts` | `playLabel` (`"Play video: "`) | Drives every `YouTubeEmbed`. See [YouTubeEmbed](#youtubeembed). |

### Consent module

`scripts/consent.ts` holds the reader's cookie choice: one record,
`{ choice: "essential" | "all", version, date, gpc? }`, under a storage
key the consumer supplies. A stored version that doesn't match the
consumer's `version` reads as unanswered, so bumping it asks everyone
again. With no answer the state is `"essential"`. A browser sending
Global Privacy Control counts as essential unless the reader chose
`"all"` while it was on (the record then carries `gpc: true`).

The state lives on `<html data-consent-state="essential|all">`, and
every change fires `consentchange` (a `CustomEvent` whose `detail` is
the choice) on the document. Another tab's change arrives through the
`storage` event.

Pass `consentStorageKey` (and `consentVersion`, default 1) to `Shell`
to stamp the state before paint, so anything keyed on it renders in
the right state with no flash. Without the prop nothing about consent
runs.

The module's exports, for a site's own consent-gated feature:

| Export | Signature | What it does |
|---|---|---|
| `ConsentChoice` | `"essential" \| "all"` | The two states. |
| `ConsentRecord` | `{ choice, version, date, gpc? }` | The stored record. |
| `ConsentOptions` | `{ storageKey: string; version?: number }` | `version` defaults to 1. |
| `CONSENT_EVENT` | `"consentchange"` | The event name. |
| `gpcOn` | `(nav?: Navigator) => boolean` | Whether the browser sends Global Privacy Control. |
| `readConsent` | `(opts: ConsentOptions) => ConsentRecord \| null` | The stored record, or null when absent, malformed, or another version. |
| `effectiveConsent` | `(opts: ConsentOptions, nav?: Navigator) => ConsentChoice` | The state after the rules above. |
| `stampConsent` | `(doc: Document, choice: ConsentChoice) => void` | Sets `data-consent-state` and fires `consentchange`. |
| `saveConsent` | `(doc: Document, opts: ConsentOptions, choice: ConsentChoice) => void` | Stores a choice (with `gpc: true` under Global Privacy Control) and stamps it. With storage blocked the choice still holds for the page. |
| `watchConsentStorage` | `(doc: Document, opts: ConsentOptions, onAnswered: () => void) => () => void` | Restamps from another tab's change and calls `onAnswered`; returns the unsubscribe. |

### Ecosystem

`scripts/ecosystem.ts` fills the Footer's Ecosystem group from a
shared JSON document, so adding a property to a family of sites does
not mean rebuilding every one of them.

```js
import { mountEcosystem } from "@half-built/astro/scripts/ecosystem.ts";

void mountEcosystem(document, {
  endpoint: "https://example.com/ecosystem.json",
  selfKey: "ui",
});
```

| Option | Type | Default | What it does |
|---|---|---|---|
| `endpoint` | `string` | required | The document's URL. The package ships no default. |
| `selfKey` | `string` | required | The entry that is this site. A document without it is refused. |
| `limit` | `number` | `6` | The most entries shown. The self entry always survives the cap. |
| `retryDelaysMs` | `number[]` | `[400, 1200]` | One fetch up front, then one retry after each delay (plus up to 250ms of jitter) on a network error, timeout, or retryable status. Each attempt times out after 3 seconds. |
| `cacheKey` | `string` | `"half-built-ecosystem"` | The local storage key of the cached document. Sites on one origin share the cache under the default. |

`Footer` keeps taking `ecosystem` and `ecosystemSelf` as typed props,
and those props are the static baseline the island replaces. Every
failure path leaves that baseline standing: no JavaScript, a dead
endpoint, a malformed payload, or a document that does not contain
`selfKey`.

The document is `{ version: 1, entries: [...] }` where each entry has
`key`, `label`, `href` (null renders unlinked), `priority` (ascending,
0 highest) and `family`. Entries are sorted with the self entry's own
family first, then by priority, then by label, and capped at `limit`.

The island caches the document in local storage for a day under
`cacheKey`. When every fetch fails it falls back to a cached copy
younger than a day. The default key is exported as
`ECOSYSTEM_CACHE_KEY` (`half-built-ecosystem`), so a cookies page can
list the key without repeating it. The module also exports
`validateDocument(raw)` (the document, or null when anything about it
is unusable), `sortEntries(entries, selfKey, limit)` (the sorted,
capped list, or null when `selfKey` is absent), `loadDocument(endpoint,
storage, now, retryDelaysMs?, cacheKey?)` (fetch with retry, then the
cache), and the `EcosystemDocument`, `EcosystemDocEntry`, and
`EcosystemOptions` types.

### Lightbox

`scripts/lightbox.ts` opens the images the content components link
through `LightboxLink` (`BlogImage`, `GalleryImage`, `MediaText`,
`Step`) in a full-window viewer. Links inside one `Gallery` or
`Walkthrough` form a set with previous and next buttons, thumbnails,
and the arrow keys.

```js
import "@half-built/css/plate-modal.css";
import "@half-built/css/lightbox.css";
import { mountLightbox } from "@half-built/astro/scripts/lightbox.ts";

mountLightbox(document);
```

| Option | Type | Default | What it does |
|---|---|---|---|
| `selector` | `string` | `"a.lightbox-link"` | Picks the links. |
| `groupSelector` | `string` | `".gallery-plates, .walkthrough"` | The containers whose links form one set. Grouping keys on `selector`, so an overridden selector still forms sets. |
| `labels` | `Partial<LightboxLabels>` | below | Renames the viewer's controls for a site that is not in English. |

| Label | Default | Used for |
|---|---|---|
| `viewer` | `"Image viewer"` | The dialog's name. |
| `close` | `"Close image viewer"` | The close box. |
| `prev` | `"Previous image"` | The previous button. |
| `next` | `"Next image"` | The next button. |
| `home` | `"HOME"` | The text of the box that returns to fit. |
| `homeAction` | `"Reset view to fit"` | That box's accessible name. |
| `image` | `(i, n) => "Image i of n"` | Each thumbnail's accessible name. |

The viewbox fills the window: the plate modal's available space (see
the css README) less the arrows, the caption, and the thumb strip; a
lone image has no arrows or strip and takes that room too. A caption
longer than one line scrolls the dialog a little.

The image opens at fit: contained in the viewbox, very tall images fit
to width, and small images never scale past 100%. The wheel or a
trackpad zooms under the pointer in proportion to the scroll; a
sideways scroll does nothing. `+` and `-` step the zoom, `0` returns
to fit, and a drag pans. Once the image is panned mostly out of view a
HOME box appears that also returns to fit. Double-click at the fit
view zooms to 100% under the cursor; anywhere else it returns to fit.

A resize or rotation while the viewer is open refits the image to the
new window. Any zoom and pan the reader had set is discarded, on
purpose: the old view was measured against a window that no longer
exists.

When the viewer's current item has not loaded yet (it was opened
before the in-page image loaded, or stepped to one that has not), the
viewbox shows the same loading label as the page's images. The swap
from the in-page image to the full-size original stays silent, since a
picture is already on screen.

Crawlers follow links, and a multi-megabyte original fetched by every
bot adds up, so keep the original out of the `href`. `LightboxLink`
given the image (`src`) and the width of the largest rendition the
page shows (`width`) links that webp and puts the original in
`data-lb-original`, which the viewer swaps to once open; the content
components above use this form. The plain form (`href`, `w`, `h`, and
an optional `original`) links whatever `href` you pass, so a
hand-built link to the original still exposes it; pass the page's
rendition as `href` and the original as `original` instead. The image
form assumes no global `image.layout` in the Astro config: with one
set, Astro adds its own `fit` to the page's renditions and the link's
webp would be a separate file. When the browser reports data saver or
a slow connection (`navigator.connection`, Chromium only), the viewer
stops at the link's `href` and skips the original; `prefersLeanData`
is exported for the same check elsewhere.

### Path player

`scripts/path-player.ts` builds a playback modal over a timeline of
samples: the caller supplies the samples, the tracks drawn under the
stage, the stage itself (`buildStage`), and a `sink` that receives
each sample as the clock moves. It opens paused under reduced motion.
It is created, not mounted: `createPathPlayer(doc, config)` returns a
handle with `open(opener)`, `close()`, and `isPlaying()`.

```js
import "@half-built/css/plate-modal.css";
import "@half-built/css/path-player.css";
import { createPathPlayer } from "@half-built/astro/scripts/path-player.ts";

const player = createPathPlayer(document, {
  title, source, caption, duration, samples, tracks,
  buildStage: (viewbox) => { /* append the stage, return true */ },
  sink: { start, move, stop },
  scrub: true, // optional
});

button.addEventListener("click", () => player.open(button));
```

| Config | Type | Default | What it does |
|---|---|---|---|
| `title` | `string` | required | The dialog's name and its top-left label. |
| `source` | `string` | required | The bottom-left label. |
| `caption` | `string` | required | The caption under the stage. On phones it hides behind the ABOUT toggle. |
| `duration` | `number` | required | The timeline's length in seconds. |
| `samples` | `S[]` | required | The samples, mapped evenly across `duration`. |
| `tracks` | `TrackSpec[]` | required | The tracks under the stage: a `BandTrack` (`kind: "band"`, `height`, `label?`, `colorAt(i)`, `envelopeAt(i)`) or a `LinesTrack` (`kind: "lines"`, `height`, `label?`, `series`, `regions`, `ticks`). |
| `buildStage` | `(viewbox: HTMLElement) => boolean \| undefined` | required | Appends the stage to the viewbox. |
| `sink` | `{ start, move, stop, pause?, resume? }` | required | Receives each sample as the clock moves. |
| `scrub` | `boolean` | `false` | Makes the timeline a seek slider. |
| `labels` | `{ play?, restart?, about?, timeline? }` | `"Play or pause"`, `"Restart"`, `"ABOUT"`, `"Timeline"` | Renames the transport, the caption toggle, and the slider (`timeline`, used only with `scrub`). |

`scrub: true` makes the timeline a seek slider: a drag pauses the
clock and seeks, and the arrow, Page, Home, and End keys step it. The
sink then gets `start` at the seek point and `move` along a drag, so
turn it on only when the stage can show any moment on demand; leave
it off for a simulation that cannot rewind. While playing, the
slider's value moves in whole seconds, so a screen reader on the
focused slider is not flooded.

### Plate frame

`components/PlateFrame.astro` renders the plate frame whole: the outer
box with the accent corners, the plate wearing `.bracket-frame` (its
rule, fading sides and padding), the corner box, and the content
element the island moves into the modal. Use it for anything framed in
a plate; `YouTubeEmbed` does. Do not reassemble the pattern's classes by
hand, which is how a frame loses a piece. Inside a `Gallery` it becomes
a plain tile (`Gallery` owns that rule).

| Prop | Type | Default | What it does |
|---|---|---|---|
| `label` | `string` | required | Names the plate in the modal (`data-plate-label`). |
| `enlargeLabel` | `string` | `` `Enlarge ${label}` `` | The corner box's accessible name. |
| `cornerClass` | `string` | none | Extra class on the corner box. |
| `plateClass` | `string` | none | Extra classes on the modal's plate, for sizing (`data-plate-class`). |
| `zoneClass` | `string` | none | Extra classes on the modal's zone, for sizing (`data-zone-class`). |
| `class` | `string` | none | Extra class on the outer box. |

The default slot is the framed content.

```astro
<PlateFrame label="Sample">
  <img src={wide.src} width={wide.width} height={wide.height} alt="..." />
</PlateFrame>
```

`scripts/plate-frame.ts` makes the `.plate-frame` pattern's corner box
(`@half-built/css`) open the full view. The frame's
`[data-plate-frame-content]` element moves into the plate modal whole,
so live content keeps running there, and a slot of the same height
holds its place. Every way out of the modal (close box, veil, Escape)
moves it back and returns focus to the corner box.

```ts
import { mountPlateFrames } from "@half-built/astro/scripts/plate-frame.ts";

mountPlateFrames(document);
```

`mountPlateFrames(root)` takes no options and returns a handle with
`destroy()`. Each frame is claimed, so a second mount (the YouTube
embed island mounts its own spots) is harmless. Per frame, optional:
`data-plate-label` names the dialog (default "Enlarged view");
`data-plate-class` and `data-zone-class` add classes to the modal's
plate and zone for sizing. Needs `plate-modal.css`.

At open the content's width over height in the page goes on it as
`--pm-ratio`, and `plate-modal.css` makes it as large as the window
allows at that shape: an image or a video enlarges and keeps its
aspect ratio. Content that fit the window inline never comes out
smaller; content larger than the window allows (a 9:16 video in a
short window) shrinks to fit, so the dialog never scrolls. The property
comes off when the content goes back.

### Image loading state

`SmartImage` renders its image inside a `<span class="img-frame">` and
mounts `mountImageLoading`. While the image downloads, the frame
carries `data-loading`: it shows the `.bracket-frame` look on the
`--band` ground with a centered `$> Loading...` label, the prompt in
`--accent-1-ink` and the rest in `--ink-muted`, and the dots step from
none to three. The image stays transparent, so the browser never draws
its alt text. On `load` or `error` the mark clears and the image fades
in; a broken image then shows its alt text. Reduced motion holds the
label at three dots. A frame too narrow for the whole label, such as
an icon-sized image or a small one at 200% text, shows no label rather
than letting it spill over its neighbors. The styles are the `img-loading` pattern in
`@half-built/css/patterns.css`.

The script sets the mark, never the server, so without JS an image
renders exactly as a bare `<img>`. The mark waits a 150ms grace period
(`LOADING_GRACE_MS`), so an image that is already loaded or arrives
from cache never shows the state, and the label leaves the DOM once
its 0.35s fade-out ends (`LOADING_FADE_MS`). `watchImage(frame, img)`
and `buildLoadingLabel(doc)` are exported for other image surfaces;
the lightbox uses `watchImage` on its viewbox.

### Search flyout

`mountSiteHeader` drives the masthead's search flyout as a
disclosure: the magnifier toggles it open and closed, opening moves
focus to the field, Escape closes and returns focus to the magnifier,
and a press or keyboard focus leaving the flyout closes it. The island
marks the wrap `data-search-js`; without it, the stylesheet's
focus-within rule opens the flyout on focus alone, so it still works
with no script. The phone menu button follows the same manners.

### Other script exports

The island modules also export their pure helpers and types:

- `scripts/theme-toggle.ts`: `Theme` (`"light" | "dark"`),
  `readStored(storage, storageKey?)` (the stored theme, or null),
  `current(doc)` (the theme on `<html>`), `apply(doc, theme)` (sets or
  clears `data-theme`).
- `scripts/code-island.ts`: `CodeTheme` (`"dark" | "light"`) and
  `CODE_THEME`, the code toggle's `ModeSpec`.
- `scripts/core/mode-toggle.ts`: `readMode`, `currentMode`, `applyMode`,
  `safeStorage`, and the `ModeSpec` and `ModeToggleOptions` types.
- `scripts/print-links.ts`: `printAddress(url)` (the domain without
  `www.` and the path without its trailing slash) and the
  `PrintLinksOptions` type.
- `scripts/subscribe.ts`: `EMAIL` (the address pattern), `MSG` (the
  default status lines and `failedAt`), `formMessages(form)` (a form's
  own `data-messages` lines), `failedMessage(form, messages)` (the
  failure line, with the public sign-up URL when the form has one).
- `scripts/lightbox.ts`: `prefersLeanData(nav)`,
  `swapToFull(target, href, doc)`, the zoom math (`fitZoom`,
  `clampZoom`, `normalizePan`, `initialView`, `zoomAt`, `outOfWhack`,
  `wheelZoomFactor`, `readout`), its constants (`MIN_NATIVE_ZOOM`,
  `MAX_NATIVE_ZOOM`, `TALL_ASPECT`, `FALLBACK_BOX`), and the
  `ZoomView`, `LightboxLabels`, and `LightboxOptions` types.
- `scripts/popout.ts`: `popoutMode(win)` (`"anchored"` or `"sheet"`),
  `offscreen(rect, viewport)`, `isSwipeClose(startY, endY,
  threshold?)`, `nextFocusableAfter(doc, anchor, skip)`, `SWIPE_CLOSE`
  (60px), and the `PopoutMode` and `PopoutOptions` types.
- `scripts/image-loading.ts`: `watchImage`, `buildLoadingLabel`,
  `LOADING_GRACE_MS`, `LOADING_FADE_MS`.
- `scripts/path-player.ts`: the `BandTrack`, `LinesTrack`,
  `TrackSpec`, `PathPlayerConfig`, and `PathPlayerHandle` types.
- Each island's options interface (`CodeIslandOptions`,
  `ConsentBannerOptions`, `FocusModeOptions`, `LinkTipOptions`,
  `RangeFillOptions`, `ScrollTopOptions`, `SiteHeaderOptions`,
  `SubscribeOptions`, `ThemeToggleOptions`, `TocOptions`,
  `YouTubeEmbedOptions`).

## Lib

Everything under `@half-built/astro/lib/`: pure functions with no DOM
and no Astro runtime, safe at build time.

| Module | Export | Signature | What it does |
|---|---|---|---|
| `lib/archive.ts` | `groupByMonth` | `(posts, locale = "en-US") => { year, month, label, count }[]` | Counts posts per month of `data.date` (UTC), newest first; `label` is "Month YYYY" in `locale`. |
| `lib/archive.ts` | `groupByYear` | `(posts, locale = "en-US") => { year, count, months }[]` | The same counts under their years, newest first; each month has the shape above, with `label` as the month alone. |
| | `countByCategory` | `(posts) => { name, slug, count }[]` | Counts posts per name in `data.categories`, sorted by name; `slug` from `slugifyCategory`. |
| `lib/drafts.ts` | `visiblePosts` | `<T extends Draftable>(posts: T[], showDrafts: boolean) => T[]` | Drops posts with `data.draft` unless `showDrafts`. |
| | `forwardLinkVisible` | `(slug, posts: ForwardLinkable[], showDrafts) => boolean` | Whether the post at `slug` is visible; throws on an unknown slug. `WhenPublished` uses it. |
| | `resolvePostHref` | `(slug, posts: Linkable[]) => string` | The post's `postPath`, drafts included; throws on an unknown slug. |
| | `postLinkHref` | `(slug, posts: Linkable[], showDrafts) => string \| null` | The href, or null while the target is a hidden draft; throws on an unknown slug. `PostLink` uses it. |
| | `Draftable`, `ForwardLinkable`, `Linkable` | types | `{ data: { draft? } }`, plus `slug`, plus `date`. |
| `lib/excerpt.ts` | `postExcerpt` | `(post: Excerptable) => string` | The card text policy (see [Derived excerpts](#derived-excerpts)). |
| | `deriveExcerpt` | `(body: string) => string \| null` | The derivation alone, with no policy. |
| | `EXCERPT_LIMIT` | `200` | The cut length in characters. |
| | `resetExcerptWarnings` | `() => void` | Clears the once-per-build draft warnings, for tests. |
| | `Excerptable` | type | `{ body?: string; data: { slug: string; draft?: boolean } }`. |
| `lib/field.ts` | `rangeTicks` | `(type: string, segments: number \| undefined) => number \| undefined` | `Field`'s tick count: a positive whole number for a `range` with `segments`, else undefined. |
| | `mergeStyle` | `(...parts: (string \| undefined)[]) => string \| undefined` | Joins the non-empty style strings with a space. |
| `lib/format-date.ts` | `formatPostDate` | `(d: Date, locale = "en-US") => string` | "Month D, YYYY" in UTC. |
| `lib/header-date.ts` | `formatHeaderDate` | `(now: Date) => string` | The masthead date box's "25, Aug 2026", in local time. |
| `lib/ordering.ts` | `publishedAt` | `(p: Publishable) => Date` | `data.published` when present, else `data.date`. |
| | `byNewest` | `(a: Publishable, b: Publishable) => number` | The newest-first comparator. Ties fall back to slug order by code unit, so a build's order is stable. |
| | `Publishable` | type | `{ data: { date: Date; published?: Date; slug?: string } }`. |
| `lib/paginate.ts` | `paginatePosts` | `<T>(items: T[], size: number) => T[][]` | Splits into pages; an empty list is one empty page. |
| | `archivePagePath` | `(page: number, base = "") => string` | Page 1 is `base/`; page N is `base/page/N/`. |
| `lib/reading-time.ts` | `readingTime` | `(text: string) => number` | Minutes at 200 words a minute, at least 1. |
| `lib/slug.ts` | `slugifyCategory` | `(name: string) => string` | Lowercase, runs of anything but `a-z0-9` to one hyphen, ends trimmed. |
| | `postPath` | `(p: { data: { date: Date; slug: string } }) => string` | The dated permalink `/YYYY/MM/DD/slug/`, in UTC. |
| | `categoryPath` | `(name: string, base = "/category") => string` | `base/<slugified name>/`. |
| | `pagePath` | `(p: { data: { slug; parent? } }) => string` | `/slug/`, or `/parent/slug/`. |
| | `internalHrefKey` | `(href: string, origins: readonly string[] = []) => string \| null` | A root-relative, slash-terminated key for an internal href, with the fragment and query stripped. An absolute href on one of `origins` reduces to its path; any other external href, or a file path such as `/feed.xml`, is null. |
| | `RESERVED_PAGE_SLUGS` | `Set<string>` | `page`, `category`, `search`, `404`. |
| | `assertPageRoutable` | `(p, parent, reserved = RESERVED_PAGE_SLUGS) => void` | Throws for a page whose `parent` matches no page, or a top-level page slugged a reserved word or a bare year. |
| `lib/toc.ts` | `tocFromHeadings` | `(headings: readonly TocHeading[], options: { depth?: 2 \| 3 } = {}) => TocItem[]` | `Toc`'s items from Astro's `render()` headings. `depth: 3` (the default) lists each `##` with its `###` nested under it; `depth: 2` lists the `##` only. An `###` before the first `##` is left out. |
| | `TocHeading`, `TocItem` | types | `{ depth, slug, text }`; `{ id, text, children }`. |
| `lib/youtube.ts` | `assertYouTubeId` | `(id: string) => string` | Returns the id, or throws unless it is 11 characters of `A-Z`, `a-z`, `0-9`, `-`, `_`. |
| | `assertYouTubeTitle` | `(title: string) => string` | Returns the title, or throws when it is blank. |
| | `parseAspect` | `(aspect: string) => string` | `"W:H"` to the CSS `"W / H"`; throws unless both are positive numbers. |
| | `watchUrl`, `thumbUrl`, `embedUrl` | `(id: string) => string` | The watch page, the `i.ytimg.com` thumbnail, and the `youtube-nocookie.com` player with `autoplay=1`. |

### Derived excerpts

Posts carry no excerpt frontmatter. `lib/excerpt.ts` derives the card
text from the post body at build time: the opening prose, consecutive
paragraphs joined by a space, cut at a word boundary within
`EXCERPT_LIMIT` (200 characters) and always ended with an ellipsis,
the reader's cue that the post continues. The run stops at the first
heading, list, blockquote, code fence, or image line, so a card never
crosses into a later section; components and the lead-break are
invisible to it. An inline `WhenPublished` teaser is dropped and its
fallback slot's text (if any) kept, since the card cannot know whether
the target has shipped: it shows what a reader sees while the target
is hidden. `content/ExcerptStart.astro` on its own line moves the
start to the paragraph after it, for a post that opens on a TL;DR or
an aside. `postExcerpt(entry)` is the policy: a published post with no
prose fails the build naming the slug, a draft warns once per build
and renders blank. It takes any entry shaped
`{ body?, data: { slug, draft? } }`, so a `CollectionEntry` passes
with no cast. A consumer calls `postExcerpt` from every place a
summary renders (cards, meta description, feed, search index) and
never stores the result. The blog is the reference consumer and
derives all four from it. The rule was settled on the blog's 54 posts
on 2026-09-13 and moved here on 2026-09-14.

## Build plugins

### Code theme and live code colors

`shiki/code-theme` is a Shiki theme, amber on dark brown, for Astro's
highlighter:

```js
// astro.config.mjs
import codeTheme from "@half-built/astro/shiki/code-theme";
import codeVars from "@half-built/astro/shiki/code-vars";

export default defineConfig({
  markdown: {
    shikiConfig: { theme: codeTheme, transformers: [codeVars] },
  },
});
```

The theme bakes its amber values into every highlighted span at build
time. `shiki/code-vars` is a Shiki transformer that rewrites those
baked values to the css package's `--code-token-*` and `--code-*`
custom properties, so highlighted code follows a runtime palette
override. The variables resolve to the same hexes the theme bakes, so
adopting the transformer changes no rendered pixel on its own. Pass it
beside the theme: the `transformers` prop of `astro:components`'
`Code`, or `markdown.shikiConfig.transformers` in an Astro config. It
also encodes the `>` that Shiki's HTML serializer leaves raw in `Code`
output, so that output passes the tooling html-validate preset.

### Footnote separators

`rehype/footnote-separators` is a rehype plugin for Markdown
footnotes. remark-gfm renders each `[^n]` as its own superscript, so
stacked references like `[^1][^2][^3]` run together as "123". The
plugin puts an `aria-hidden` superscript comma between references
that touch (whitespace counts as touching) and leaves references
split by prose alone. That check needs the text between them, which a
CSS sibling selector cannot see, so it lives in the markup. Add it to
`markdown.rehypePlugins` in an Astro config; MDX inherits it.

## Import notes

Wildcard subpath imports need explicit file extensions under
TypeScript's bundler mode: `@half-built/astro/lib/slug.ts` and
`@half-built/astro/components/Shell.astro`, not extensionless forms.
Vite resolves either; `tsc --noEmit` only accepts the explicit one.
The build plugins are the exception: `shiki/code-theme`,
`shiki/code-vars`, and `rehype/footnote-separators` are exported
without an extension.

The `Masthead.astro` export is an alias for `SiteHeader.astro`, the
same component under its public name.

| Import path | Resolves to |
|---|---|
| `@half-built/astro/components/*` | `src/components/*` |
| `@half-built/astro/components/Masthead.astro` | `src/components/SiteHeader.astro` |
| `@half-built/astro/content/*` | `src/components/content/*` |
| `@half-built/astro/scripts/*` | `src/scripts/*` |
| `@half-built/astro/lib/*` | `src/lib/*` |
| `@half-built/astro/shiki/code-theme` | `src/shiki/code-theme.mjs` |
| `@half-built/astro/shiki/code-vars` | `src/shiki/code-vars.mjs` |
| `@half-built/astro/rehype/footnote-separators` | `src/rehype/footnote-separators.mjs` |

### Internal modules

Some modules are reachable through the `scripts/*` export but are
internal: they can change or disappear in any release, minor and patch
included, and are not covered by semver. They are
`scripts/core/*`, `scripts/path-player-math.ts`,
`scripts/path-player-paint.ts`, and `scripts/plate-modal.ts`
(`buildPlateModal`, `PlateModalRefs`, `measureStage`, and `Stage`). Two parts of `scripts/core/`
are public because the components' props need them:
`scripts/core/badges.ts` (`Badge`, `GENAI_BADGE`, `DEMO_BADGE`,
`GUEST_BADGE`) and, from `scripts/core/icons.ts`, the `IconName` type,
the `ICON_*` strings, and `ICON_NAMES`, every registry key in order for
a site that shows the whole set.

### Inline styles and html-validate

Some components set inline styles: `Meter` (`--meter-fill`,
`--meter-segments`), `Field` with `segments` (`--range-segments`),
`Meter` and `Field` scale labels (`--scale-at`),
`YouTubeEmbed` (`--yt-aspect`), `Gallery`
(`--gallery-cols`), `Spacer` (`height`), `CategoryCard`
(`background-image`), `Palette` (`background-color`), and `PostCard`
with `heroPosition` (`object-position`). The tooling html-validate
preset allows each of them. A consumer keeping a local copy of
`htmlvalidate.json` must keep its `no-inline-style` allowlist in step.
See the full list in the @half-built/tooling README.

## Provenance

Extracted from the private `half-built-robots-blog` repository, where
these components were built and used in production. The decisions
behind them are in the [design record](https://github.com/curthenrichs/half-built-ui/blob/main/docs/design-record.md).
