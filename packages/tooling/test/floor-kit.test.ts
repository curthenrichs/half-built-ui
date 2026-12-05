import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { FLOOR, serveDist } from "../src/test-kit/floor.mjs";

/* The floor kit runs from a consumer's floor folder, an install of old
   Playwright releases that may not resolve anything else, so these
   checks hold it to Node-only imports and test its server here. The
   suite itself runs in the floor engines: site/floor in the ui's CI. */

const KIT = new URL("../src/test-kit/floor.mjs", import.meta.url);
const read = (url: URL): string => readFileSync(url, "utf-8");

describe("floor kit", () => {
  it("imports nothing but Node", () => {
    const specifiers = [
      ...read(KIT).matchAll(/^import .* from "([^"]+)";$/gm),
    ].map((m) => m[1]);

    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((s) => !s.startsWith("node:"))).toEqual([]);
  });

  it("reads the floor versions from browser-floor.json beside it", () => {
    expect(FLOOR).toEqual(
      JSON.parse(read(new URL("../src/browser-floor.json", import.meta.url))),
    );
  });

  it("has a .d.mts with the same exports", () => {
    const exportsOf = (source: string): string[] =>
      [...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)]
        .map((m) => m[1])
        .sort();

    expect(
      exportsOf(read(new URL("../src/test-kit/floor.d.mts", import.meta.url))),
    ).toEqual(exportsOf(read(KIT)));
  });
});

describe("floor kit: serveDist", () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const dist = mkdtempSync(join(tmpdir(), "floor-dist-"));

    mkdirSync(join(dist, "about"));
    writeFileSync(join(dist, "index.html"), "<p>home</p>");
    writeFileSync(join(dist, "about", "index.html"), "<p>about</p>");
    writeFileSync(join(dist, "404.html"), "<p>lost</p>");
    writeFileSync(join(dist, "app.mjs"), "export {};");
    writeFileSync(join(dist, "photo.avif"), "");

    server = await serveDist(dist);
    origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(() => {
    server.close();
  });

  it("serves a directory's index.html", async () => {
    const r = await fetch(`${origin}/about/`);

    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await r.text()).toBe("<p>about</p>");
  });

  it("answers a missing path with 404.html and a 404", async () => {
    const r = await fetch(`${origin}/nowhere/`);

    expect(r.status).toBe(404);
    expect(await r.text()).toBe("<p>lost</p>");
  });

  it("types modules and modern images", async () => {
    expect((await fetch(`${origin}/app.mjs`)).headers.get("content-type")).toBe(
      "text/javascript",
    );

    expect(
      (await fetch(`${origin}/photo.avif`)).headers.get("content-type"),
    ).toBe("image/avif");
  });
});
