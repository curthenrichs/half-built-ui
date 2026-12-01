/* The YouTube embed's pure helpers: id and aspect validation at build
   time, and the three URLs the embed ever uses. */
import { describe, it, expect } from "vitest";
import {
  assertYouTubeId,
  assertYouTubeTitle,
  embedUrl,
  parseAspect,
  thumbUrl,
  watchUrl,
} from "../src/lib/youtube";

const ID = "dQw4w9WgXcQ";

describe("youtube helpers", () => {
  it("assertYouTubeId accepts an 11-character id", () => {
    expect(assertYouTubeId(ID)).toBe(ID);
    expect(assertYouTubeId("a-b_c-d_e-f")).toBe("a-b_c-d_e-f");
  });

  it("assertYouTubeId throws on anything else, naming the value", () => {
    expect(() => assertYouTubeId("short")).toThrow(/short/);
    expect(() => assertYouTubeId("has space!!")).toThrow(/has space!!/);
    expect(() => assertYouTubeId(`${ID}x`)).toThrow();
  });

  it("assertYouTubeTitle keeps a title and throws on a blank one, naming the prop", () => {
    expect(assertYouTubeTitle("Sample video")).toBe("Sample video");
    expect(() => assertYouTubeTitle("")).toThrow(/title/);
    expect(() => assertYouTubeTitle("   ")).toThrow(/title/);
  });

  it("parseAspect turns W:H into a CSS aspect-ratio", () => {
    expect(parseAspect("16:9")).toBe("16 / 9");
    expect(parseAspect("9:16")).toBe("9 / 16");
    expect(parseAspect("4:3")).toBe("4 / 3");
    expect(parseAspect("2.39:1")).toBe("2.39 / 1");
  });

  it("parseAspect throws on a bad ratio, naming the value", () => {
    expect(() => parseAspect("16x9")).toThrow(/16x9/);
    expect(() => parseAspect("0:9")).toThrow(/0:9/);
    expect(() => parseAspect("-1:2")).toThrow(/-1:2/);
    expect(() => parseAspect("")).toThrow();
  });

  it("builds the watch, thumbnail and nocookie embed URLs", () => {
    expect(watchUrl(ID)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    expect(thumbUrl(ID)).toBe(
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );

    expect(embedUrl(ID)).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
    );
  });
});
