/* The YouTube embed island (YouTubeEmbed.astro). The server renders
   only the essential-only state: the house image, "Video on YouTube.",
   a link that reopens the consent banner and a plain link out. Nothing
   from Google is in the HTML.

   When <html data-consent-state> is "all" (at mount, or on a later
   consentchange) each spot gets a poster: the real thumbnail and a play
   button. Pressing play swaps the poster for the youtube-nocookie
   player with autoplay=1; the press is the engagement, so nothing ever
   plays on its own. Going back to essential removes posters and
   players and closes a popped-out plate.

   The spot is a plate frame, so the corner box pops the poster onto the
   plate modal (mountPlateFrames, mounted here per spot and claimed, so
   the site's own mount is harmless). A video started inline hides the
   corner box (moving a playing iframe restarts it, and YouTube's own
   fullscreen covers the big view). A video started on the plate goes
   back to a fresh poster when the plate closes, for the same reason.

   The lightbox never sees a spot: it collects lightbox links only. */
import { claim, release, type Island, type IslandHandle } from "./core/island";
import { docOf } from "./core/dom";
import { ICON_PLAY } from "./core/icons";
import { CONSENT_EVENT } from "./consent";
import { mountPlateFrames } from "./plate-frame";
import { embedUrl, thumbUrl } from "../lib/youtube";

export interface YouTubeEmbedOptions {
  /* The play button's accessible name is this plus the video title. */
  playLabel?: string;
}

const ALLOW = "autoplay; encrypted-media; picture-in-picture; fullscreen";

export const mountYouTubeEmbeds: Island<YouTubeEmbedOptions> = (
  root,
  options = {},
): IslandHandle => {
  const { playLabel = "Play video: " } = options;
  const doc = docOf(root);
  const cleanups: (() => void)[] = [];

  const spots = [
    ...root.querySelectorAll<HTMLElement>("[data-yt-spot]"),
  ].filter((s) => claim(s, "youtube-embed"));

  for (const spot of spots) {
    const id = spot.dataset.id ?? "";
    const title = spot.dataset.title ?? "";
    const box = spot.querySelector<HTMLElement>(".yt-frame");

    if (!box) continue;

    const plates = mountPlateFrames(spot);

    const poster = (): HTMLButtonElement => {
      const btn = doc.createElement("button");

      btn.type = "button";
      btn.className = "yt-poster";
      btn.dataset.ytPlay = "";

      const img = doc.createElement("img");

      img.className = "yt-thumb";
      img.src = thumbUrl(id);
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";

      const glyph = doc.createElement("span");

      glyph.className = "yt-play";
      glyph.setAttribute("aria-hidden", "true");
      glyph.innerHTML = ICON_PLAY;

      const name = doc.createElement("span");

      name.className = "screen-reader-text";
      name.textContent = `${playLabel}${title}`;
      btn.append(img, glyph, name);

      return btn;
    };

    const player = (): HTMLIFrameElement => {
      const f = doc.createElement("iframe");

      f.className = "yt-player";
      f.src = embedUrl(id);
      f.title = title;
      f.setAttribute("allow", ALLOW);
      f.setAttribute("allowfullscreen", "");
      f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");

      return f;
    };

    const clear = (): void => {
      for (const el of box.querySelectorAll(".yt-poster, .yt-player")) {
        el.remove();
      }

      spot.classList.remove("is-playing");
    };

    const sync = (): void => {
      const all = doc.documentElement.dataset.consentState === "all";

      if (!all) {
        /* Close a popped plate first, so its content (the box) is back
           in the page before it is cleared. */
        box.closest("dialog")?.close();
        clear();

        return;
      }

      if (!box.querySelector(".yt-poster, .yt-player")) box.append(poster());
    };

    const onClick = (e: Event): void => {
      const t = e.target;

      if (!(t instanceof Element)) return;

      const btn = t.closest<HTMLElement>("[data-yt-play]");

      if (!btn || !box.contains(btn)) return;

      const iframe = player();

      btn.replaceWith(iframe);

      const dialog = box.closest("dialog");

      if (dialog) {
        dialog.addEventListener(
          "close",
          () => {
            if (iframe.isConnected) iframe.replaceWith(poster());
          },
          { once: true },
        );
      } else {
        spot.classList.add("is-playing");
      }
    };

    /* The box travels into the plate modal and back, so the listener
       sits on the box itself rather than the spot. */
    box.addEventListener("click", onClick);
    doc.addEventListener(CONSENT_EVENT, sync);
    sync();

    cleanups.push(() => {
      box.removeEventListener("click", onClick);
      doc.removeEventListener(CONSENT_EVENT, sync);
      plates.destroy();
      clear();
      release(spot, "youtube-embed");
    });
  }

  return {
    destroy(): void {
      for (const c of cleanups) c();
    },
  };
};
