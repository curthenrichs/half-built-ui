import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* find-chrome.mjs exists so a consumer's plain Node scripts (the
   blog's og-card and visual-check) can import the finder from
   node_modules, which Node refuses for TypeScript. Its behavior is
   tested through browser-server.ts's re-export in
   browser-server-offline.test.ts. */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

describe("find-chrome.mjs", () => {
  it("loads in plain Node through the package specifier", () => {
    const r = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'const m = await import("@half-built/tooling/test-kit/find-chrome.mjs"); console.log(typeof m.findChrome);',
      ],
      { cwd: ROOT, encoding: "utf-8" },
    );

    expect(r.stderr).toBe("");
    expect(r.stdout.trim()).toBe("function");
  });

  it("is what browser-server.ts exports", async () => {
    const direct = await import("../src/test-kit/find-chrome.mjs");
    const viaKit = await import("../src/test-kit/browser-server.ts");

    expect(viaKit.findChrome).toBe(direct.findChrome);
  });

  it("has types for its one export", () => {
    const types = readFileSync(
      new URL("../src/test-kit/find-chrome.d.mts", import.meta.url),
      "utf-8",
    );

    expect(types).toMatch(/^export function findChrome\(\): string;$/m);
  });
});
