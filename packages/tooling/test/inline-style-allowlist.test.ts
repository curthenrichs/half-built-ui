import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/* The html-validate preset's no-inline-style allowlist must cover every
   property a package component writes inline, or a consumer's
   validation fails on the package's own markup. The tooling README
   documents the list for consumers who keep a local copy, so it must
   name every entry too. */

const preset = JSON.parse(
  readFileSync(new URL("../src/htmlvalidate.json", import.meta.url), "utf-8"),
) as {
  rules: Record<string, [string, { allowedProperties: string[] }]>;
};

const allowed = preset.rules["no-inline-style"][1].allowedProperties;

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf-8");

const astroSrc = fileURLToPath(new URL("../../astro/src", import.meta.url));

const astroFiles = readdirSync(astroSrc, { recursive: true, encoding: "utf-8" })
  .filter((f) => f.endsWith(".astro"))
  .map((f) => join(astroSrc, f));

/* Property names from the string and template literals in a piece of
   source: anything shaped like `name:` inside quotes or backticks. */
function propertiesIn(source: string): string[] {
  const names: string[] = [];
  const literals = source.match(/`[^`]*`|"[^"]*"|'[^']*'/g) ?? [];

  for (const literal of literals) {
    for (const m of literal.matchAll(
      /(?:^|[\s;`"'{])(--[a-z0-9-]+|[a-z][a-z-]*)\s*:/g,
    )) {
      names.push(m[1]);
    }
  }

  return names;
}

/* The source a style attribute's value comes from: a literal in place,
   or, for `style={name}`, the initializer of `const name = ...` in the
   frontmatter. A name with no const (a passed-through prop) carries no
   literal of the component's own. */
function styleSources(source: string): string[] {
  const out: string[] = [];

  for (const m of source.matchAll(/\bstyle=("[^"]*"|\{)/g)) {
    if (m[1] !== "{") {
      out.push(m[1]);
      continue;
    }

    /* Balance braces to the attribute's closing one, since template
       literals carry their own `${...}`. */
    const start = m.index + m[0].length;
    let depth = 1;
    let end = start;

    while (depth > 0 && end < source.length) {
      if (source[end] === "{") depth += 1;
      if (source[end] === "}") depth -= 1;
      end += 1;
    }

    const expr = source.slice(start, end - 1).trim();
    const ident = /^[A-Za-z_$][\w$]*$/.exec(expr);

    if (ident === null) {
      out.push(expr);
      continue;
    }

    const decl = new RegExp(
      `const\\s+${ident[0]}\\s*=([\\s\\S]*?);\\s*\\n`,
    ).exec(source);

    if (decl !== null) out.push(decl[1]);
  }

  return out;
}

const emitted = new Map<string, string[]>();

for (const file of astroFiles) {
  const source = readFileSync(file, "utf-8");

  for (const chunk of styleSources(source)) {
    for (const name of propertiesIn(chunk)) {
      emitted.set(name, [...(emitted.get(name) ?? []), file]);
    }
  }
}

describe("html-validate no-inline-style allowlist", () => {
  it("finds the inline properties the components are known to write", () => {
    /* Guards the scan itself: a regex that matched nothing would pass
       the coverage test below vacuously. */
    for (const known of [
      "height",
      "background-image",
      "--gallery-cols",
      "object-position",
      "background-color",
      "--meter-fill",
      "--meter-segments",
      "--range-segments",
      "--yt-aspect",
      "--yt-ratio",
    ]) {
      expect(emitted.has(known), known).toBe(true);
    }
  });

  it("allows every property a package component writes inline", () => {
    const missing = [...emitted.keys()].filter((p) => !allowed.includes(p));

    expect(
      missing.map((p) => `${p} (${(emitted.get(p) ?? []).join(", ")})`),
    ).toEqual([]);
  });

  it("is listed in full in the tooling README", () => {
    const unlisted = allowed.filter((p) => !readme.includes(`\`${p}\``));

    expect(unlisted).toEqual([]);
  });
});
