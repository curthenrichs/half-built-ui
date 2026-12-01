/* The screen-reader workflow is non-blocking by ruling: it runs
   nightly and by hand, and no push or release waits on it. NVDA is
   supported, so its failure turns the nightly run red; VoiceOver is
   experimental (hosted macOS runners speak live regions unreliably)
   and fails quietly. These checks keep it that way, and keep its
   Playwright runner on the release the rest of the repo pins. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf-8");

const devDeps = (path: string): Record<string, string> =>
  (JSON.parse(read(path)) as { devDependencies: Record<string, string> })
    .devDependencies;

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<
    string,
    {
      "continue-on-error"?: string;
      strategy: {
        matrix: { include: { reader: string; experimental: boolean }[] };
      };
    }
  >;
}

const SR = load(read(".github/workflows/screen-readers.yml")) as Workflow;

describe("screen-reader workflow", () => {
  it("runs only on a schedule or by hand", () => {
    expect(Object.keys(SR.on).sort()).toEqual([
      "schedule",
      "workflow_dispatch",
    ]);
  });

  it("is called by neither CI nor the release", () => {
    for (const path of [
      ".github/workflows/ci.yml",
      ".github/workflows/release.yml",
    ]) {
      expect(read(path)).not.toContain("screen-readers");
    }
  });

  it("lets only the experimental reader, VoiceOver, fail quietly", () => {
    const { flows } = SR.jobs;

    expect(flows["continue-on-error"]).toMatch(
      /^\$\{\{ matrix\.experimental \}\}$/,
    );

    expect(
      Object.fromEntries(
        flows.strategy.matrix.include.map((r) => [r.reader, r.experimental]),
      ),
    ).toEqual({ nvda: false, voiceover: true });
  });

  it("pins @playwright/test to the workspace's playwright", () => {
    expect(devDeps("site/package.json")["@playwright/test"]).toBe(
      devDeps("package.json").playwright,
    );
  });
});
