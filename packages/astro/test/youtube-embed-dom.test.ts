// @vitest-environment jsdom
/* The YouTube embed island against a fixture mirroring
   YouTubeEmbed.astro's server markup (the essential-only state, the
   only one the server renders). Nothing from Google may exist in the
   DOM until the state is "all"; the player only on a press. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mountYouTubeEmbeds } from "../src/scripts/youtube-embed";
import { mountLightbox } from "../src/scripts/lightbox";
import { stampConsent } from "../src/scripts/consent";
import { polyfillDialog } from "../../tooling/src/test-kit/helpers";
import type { IslandHandle } from "../src/scripts/core/island";

const GOOGLE =
  /youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com/;

const spot = (id: string, title: string) => `
<figure class="yt-spot" data-yt-spot data-id="${id}" data-title="${title}">
  <div class="plate-frame" data-plate-label="${title}">
    <div class="plate-frame-plate">
      <button type="button" class="icon-box plate-frame-corner" aria-label="Enlarge video: ${title}">+</button>
      <div data-plate-frame-content>
        <div class="yt-frame" style="aspect-ratio: 16 / 9">
          <div class="yt-house">
            <p><strong>Video on YouTube.</strong> Change your
              <a href="#consent-banner" data-consent-open>cookie settings</a> to watch it here, or
              <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">watch on YouTube</a>.</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</figure>`;

const PAGE = `<main>${spot("dQw4w9WgXcQ", "First")}${spot("aaaaaaaaaaa", "Second")}</main>`;

let handle: IslandHandle | undefined;

function requestUrls(): string[] {
  return [...document.querySelectorAll("[src], [srcset]")].flatMap((el) => [
    el.getAttribute("src") ?? "",
    el.getAttribute("srcset") ?? "",
  ]);
}

function first(): HTMLElement {
  const s = document.querySelector<HTMLElement>("[data-yt-spot]");

  if (!s) throw new Error("no spot");

  return s;
}

function play(s: HTMLElement): void {
  const btn = s.querySelector<HTMLButtonElement>("[data-yt-play]");

  if (!btn) throw new Error("no play button");

  btn.click();
}

beforeEach(() => {
  polyfillDialog();
  document.body.innerHTML = PAGE;
  document.documentElement.dataset.consentState = "essential";
});

afterEach(() => {
  handle?.destroy();
  handle = undefined;
  document.body.innerHTML = "";
});

describe("YouTube embeds", () => {
  it("essential: no img, iframe, src or srcset points at a Google host", () => {
    handle = mountYouTubeEmbeds(document);

    expect(requestUrls().filter((u) => GOOGLE.test(u))).toEqual([]);
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector("[data-yt-play]")).toBeNull();
  });

  it("consentchange to all builds one poster per spot with the hqdefault thumbnail and no iframe", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");

    const thumbs = [
      ...document.querySelectorAll<HTMLImageElement>(".yt-poster img"),
    ];

    expect(thumbs.map((i) => i.getAttribute("src"))).toEqual([
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      "https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg",
    ]);

    expect(document.querySelector("iframe")).toBeNull();

    expect(first().querySelector("[data-yt-play]")?.textContent).toContain(
      "Play video: First",
    );
  });

  it("a page loaded in the all state builds posters at mount", () => {
    document.documentElement.dataset.consentState = "all";
    handle = mountYouTubeEmbeds(document);

    expect(document.querySelectorAll(".yt-poster")).toHaveLength(2);
  });

  it("pressing play builds the nocookie iframe with autoplay=1, the title and the allow list, and marks the spot is-playing", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");
    play(first());

    const frames = document.querySelectorAll("iframe");

    expect(frames).toHaveLength(1);

    const f = frames[0];

    expect(f.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
    );

    expect(f.getAttribute("title")).toBe("First");

    expect(f.getAttribute("allow")).toBe(
      "autoplay; encrypted-media; picture-in-picture; fullscreen",
    );

    expect(f.hasAttribute("allowfullscreen")).toBe(true);
    expect(first().querySelector(".yt-poster")).toBeNull();
    expect(first().classList.contains("is-playing")).toBe(true);
  });

  it("consentchange back to essential removes posters and iframes and restores the house", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");
    play(first());
    stampConsent(document, "essential");

    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector(".yt-poster")).toBeNull();
    expect(first().classList.contains("is-playing")).toBe(false);
    expect(document.querySelectorAll(".yt-house")).toHaveLength(2);
    expect(requestUrls().filter((u) => GOOGLE.test(u))).toEqual([]);
  });

  it("withdrawing with the plate modal open closes it and returns the house", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");
    first().querySelector<HTMLButtonElement>(".plate-frame-corner")?.click();

    const dialog = document.querySelector("dialog");

    expect(dialog?.open).toBe(true);

    stampConsent(document, "essential");

    expect(dialog?.open).toBe(false);
    expect(first().querySelector(".yt-house")).not.toBeNull();

    expect(
      first().querySelector(".plate-frame")?.classList.contains("is-popped"),
    ).toBe(false);

    expect(document.querySelector(".yt-poster")).toBeNull();
  });

  it("a play pressed in the plate modal, then closed, leaves a poster inline, not the iframe", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");
    first().querySelector<HTMLButtonElement>(".plate-frame-corner")?.click();

    const dialog = document.querySelector("dialog");

    if (!dialog) throw new Error("no plate modal");

    play(dialog);

    expect(dialog.querySelector("iframe")).not.toBeNull();
    expect(first().classList.contains("is-playing")).toBe(false);

    dialog.close();

    expect(document.querySelector("iframe")).toBeNull();
    expect(first().querySelector(".yt-poster")).not.toBeNull();
  });

  it("the lightbox ignores spots: a gallery with one image and one spot is a set of one", () => {
    document.body.innerHTML = `<div class="gallery-plates">
      <figure class="gallery-plate"><a class="lightbox-link" href="/a.png" data-lb-w="10" data-lb-h="10"><img src="/a.png" alt=""></a></figure>
      ${spot("dQw4w9WgXcQ", "Clip")}
    </div>`;

    document.documentElement.dataset.consentState = "all";
    handle = mountYouTubeEmbeds(document);

    const lb = mountLightbox(document);

    document.querySelector<HTMLAnchorElement>("a.lightbox-link")?.click();

    expect(document.querySelector<HTMLElement>(".lb-counter")?.hidden).toBe(
      true,
    );

    lb.destroy();
  });

  it("a repeat consentchange to all after play keeps the one iframe and adds no poster", () => {
    handle = mountYouTubeEmbeds(document);
    stampConsent(document, "all");
    play(first());
    stampConsent(document, "all");

    expect(first().querySelectorAll("iframe")).toHaveLength(1);
    expect(first().querySelector(".yt-poster")).toBeNull();
  });

  it("mounting twice is a no-op: one poster per spot", () => {
    handle = mountYouTubeEmbeds(document);

    const second = mountYouTubeEmbeds(document);

    stampConsent(document, "all");

    expect(document.querySelectorAll(".yt-poster")).toHaveLength(2);
    second.destroy();
    expect(document.querySelectorAll(".yt-poster")).toHaveLength(2);
  });

  it("the playLabel option names the play button", () => {
    document.documentElement.dataset.consentState = "all";
    handle = mountYouTubeEmbeds(document, { playLabel: "Watch: " });

    expect(
      first().querySelector("[data-yt-play] .screen-reader-text")?.textContent,
    ).toBe("Watch: First");
  });

  it("destroy removes the posters and releases the claim", () => {
    document.documentElement.dataset.consentState = "all";
    mountYouTubeEmbeds(document).destroy();

    expect(document.querySelector(".yt-poster")).toBeNull();

    handle = mountYouTubeEmbeds(document);

    expect(document.querySelectorAll(".yt-poster")).toHaveLength(2);
  });

  it("a spot without a .yt-frame is skipped without throwing", () => {
    document.body.innerHTML = `<main><figure class="yt-spot" data-yt-spot data-id="bbbbbbbbbbb" data-title="Broken"></figure>${spot("dQw4w9WgXcQ", "First")}</main>`;

    expect(() => {
      handle = mountYouTubeEmbeds(document);
      stampConsent(document, "all");
    }).not.toThrow();

    expect(document.querySelectorAll(".yt-poster")).toHaveLength(1);
  });

  it("destroy stops reacting to consent changes", () => {
    handle = mountYouTubeEmbeds(document);
    handle.destroy();
    handle = undefined;
    stampConsent(document, "all");

    expect(document.querySelector(".yt-poster")).toBeNull();
  });
});
