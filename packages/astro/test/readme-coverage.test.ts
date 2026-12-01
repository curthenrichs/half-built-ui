/* The README ships in the tarball and is the package's reference, so
   every public component and island must at least be named in it. A
   new .astro file under src/components or a new exported mount*
   function under src/scripts fails this test until the README
   documents it. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const README = readFileSync(new URL("../README.md", import.meta.url), "utf-8");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)],
  );
}

const COMPONENTS = walk(
  fileURLToPath(new URL("../src/components", import.meta.url)),
)
  .filter((f) => f.endsWith(".astro"))
  .map((f) => basename(f, ".astro"));

const MOUNTS = walk(fileURLToPath(new URL("../src/scripts", import.meta.url)))
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) =>
    [
      ...readFileSync(f, "utf-8").matchAll(
        /(?<=export\s+(?:async\s+)?(?:function|const)\s+)mount\w*/g,
      ),
    ].map((m) => m[0]),
  );

const named = (name: string) => new RegExp(`\\b${name}\\b`).test(README);

describe("README coverage", () => {
  it("finds components and mount functions to check", () => {
    expect(COMPONENTS.length).toBeGreaterThan(0);
    expect(MOUNTS.length).toBeGreaterThan(0);
  });

  it("names every component under src/components", () => {
    expect(COMPONENTS.filter((c) => !named(c))).toEqual([]);
  });

  it("names every exported mount function under src/scripts", () => {
    expect(MOUNTS.filter((m) => !named(m))).toEqual([]);
  });
});
