/* The YouTube embed's pure helpers. The id and the aspect are checked
   at build time, so a typo in content fails the build with the value in
   the message instead of rendering a broken box. These are the only
   three URLs the embed ever uses: the watch page is a plain link (no
   request until the reader follows it), the thumbnail and the nocookie
   player are fetched only after the reader allows all cookies. */

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ASPECT_RE = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/;

export function assertYouTubeId(id: string): string {
  if (!ID_RE.test(id)) {
    throw new Error(
      `YouTubeEmbed: "${id}" is not a YouTube video id (11 characters of A-Z, a-z, 0-9, - or _)`,
    );
  }

  return id;
}

/* The title names the play button and the player's frame for screen
   readers, so a blank one fails the build like a bad id. */
export function assertYouTubeTitle(title: string): string {
  if (title.trim() === "") {
    throw new Error(
      "YouTubeEmbed: the title prop is blank; it names the video for screen readers",
    );
  }

  return title;
}

/* "W:H" to the CSS aspect-ratio "W / H". Any positive ratio, so a
   cinema clip or a square one fits as well as 16:9 and 9:16. */
export function parseAspect(aspect: string): string {
  const m = ASPECT_RE.exec(aspect);

  if (!m || Number(m[1]) <= 0 || Number(m[2]) <= 0) {
    throw new Error(
      `YouTubeEmbed: aspect "${aspect}" must be "W:H" with positive numbers, like "16:9"`,
    );
  }

  return `${m[1]} / ${m[2]}`;
}

export const watchUrl = (id: string): string =>
  `https://www.youtube.com/watch?v=${id}`;

export const thumbUrl = (id: string): string =>
  `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/* autoplay=1 is safe here because this URL is only ever loaded by the
   reader's press on play: the press is the engagement, and autoplay
   makes that one press start the video. */
export const embedUrl = (id: string): string =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
