import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertFreshDist } from "../src/test-kit/fresh-dist.js";

let root = "";

function file(path: string, seconds: number): void {
  const full = join(root, path);

  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, "x");
  utimesSync(full, seconds, seconds);
}

const check = (): void => {
  assertFreshDist(join(root, "dist"), [
    join(root, "src"),
    join(root, "config.mjs"),
  ]);
};

describe("assertFreshDist", () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "half-built-fresh-"));
    file("src/pages/a.astro", 1000);
    file("config.mjs", 1000);
    file("dist/index.html", 2000);
    file("dist/old/kept.png", 500);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("passes a build newer than every source", () => {
    expect(check).not.toThrow();
  });

  it("names a source newer than the build", () => {
    file("src/deep/b.css", 3000);
    expect(check).toThrow(/b\.css.*newer than the build/);
  });

  it("reads a single file source", () => {
    file("config.mjs", 3000);
    expect(check).toThrow(/config\.mjs/);
  });

  it("ignores node_modules and .astro", () => {
    file("src/node_modules/x/y.js", 3000);
    file("src/.astro/types.d.ts", 3000);
    expect(check).not.toThrow();
  });

  it("says there is no build", () => {
    rmSync(join(root, "dist"), { recursive: true });
    expect(check).toThrow(/no build/);
  });

  it("a missing source is an error, not a pass", () => {
    expect(() => {
      assertFreshDist(join(root, "dist"), [join(root, "gone")]);
    }).toThrow(/gone/);
  });
});
