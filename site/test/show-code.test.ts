/* Demo code opens on request (owner, 2026-11-30: people don't see a
   snippet until they opt in). Every code sample on the main page goes
   through ShowCode, the site's one code disclosure, except the blocks
   where the code is the demo itself: the install line, the post body
   the derived excerpt is cut from, and the Code block specimen. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_SRC = fileURLToPath(new URL("../src/", import.meta.url));

const INDEX = readFileSync(join(SITE_SRC, "pages/index.astro"), "utf-8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/* Each open CodeBlock, named by the filename it carries or else the
   lang of its Code. */
function openBlocks(source: string): string[] {
  return [...source.matchAll(/<CodeBlock\b([^>]*)>([\s\S]*?)<\/CodeBlock>/g)].map(
    (m) => {
      const filename = /filename="([^"]+)"/.exec(m[1]);

      if (filename) return filename[1];

      const lang = /lang="([^"]+)"/.exec(m[2]);

      return lang ? lang[1] : "unknown";
    },
  );
}

describe("show code", () => {
  it("only the blocks that are the demo render open", () => {
    expect(openBlocks(INDEX)).toEqual([
      "shellscript",
      "sample-post.mdx",
      "example.py",
    ]);
  });

  it("no site file still uses the old Imports component", () => {
    const users = files(SITE_SRC).filter((f) =>
      /\bImports\.astro\b|<Imports\b/.test(readFileSync(f, "utf-8")),
    );

    expect(users).toEqual([]);
  });
});
