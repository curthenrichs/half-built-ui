/* The browser suites read site/dist. Run against a build older than its
   sources they would pass or fail on code that is no longer there. */
import { fileURLToPath } from "node:url";
import { assertFreshDist } from "@half-built/tooling/test-kit/fresh-dist.ts";

const at = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

export default function setup(): void {
  assertFreshDist(
    at("../dist"),
    [
      "../src",
      "../public",
      "../astro.config.mjs",
      "../postcss.config.mjs",
      "../../packages/css/src",
      "../../packages/astro/src",
    ].map(at),
  );
}
