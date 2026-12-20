/* NVDA and VoiceOver are both supported, by ruling: they run in ci.yml
   on every push, and a failure fails the run a release waits on. These
   checks keep it that way, keep the job on the tooling package's
   screen-reader kit, and keep its Playwright runner on the release the
   rest of the repo pins. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { load } from "js-yaml";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf-8");

const devDeps = (path: string): Record<string, string> =>
  (JSON.parse(read(path)) as { devDependencies: Record<string, string> })
    .devDependencies;

interface Workflow {
  on?: Record<string, unknown>;
  jobs: Record<string, Job | undefined>;
}

interface Job {
  "continue-on-error"?: unknown;
  if?: string;
  strategy: { matrix: { include: { reader: string; os: string }[] } };
  steps: { run?: string; "continue-on-error"?: unknown }[];
}

const WORKFLOWS = ".github/workflows/";
const CI = load(read(`${WORKFLOWS}ci.yml`)) as Workflow;
const JOB = CI.jobs["screen-readers"];

describe("screen readers in CI", () => {
  it("runs NVDA on Windows and VoiceOver on macOS", () => {
    expect(JOB?.strategy.matrix.include.map((r) => [r.reader, r.os])).toEqual([
      ["nvda", "windows-latest"],
      ["voiceover", "macos-latest"],
    ]);
  });

  it("lets neither reader fail quietly or be skipped", () => {
    expect(JOB).toBeDefined();
    expect(JOB).not.toHaveProperty("continue-on-error");
    expect(JOB).not.toHaveProperty("if");

    for (const step of JOB?.steps ?? []) {
      expect(step).not.toHaveProperty("continue-on-error");
    }
  });

  it("has no scheduled workflow", () => {
    for (const file of readdirSync(
      new URL(`../../${WORKFLOWS}`, import.meta.url),
    )) {
      const { on } = load(read(WORKFLOWS + file)) as Workflow;
      expect(Object.keys(on ?? {}), file).not.toContain("schedule");
    }
  });

  /* The site runs the screen-reader kit as a consumer would, so the
     ui's CI proves the kit the blog adopts: no setup, config or
     flows of its own. */
  it("sets the reader up through the tooling kit, with no setup pin of its own", () => {
    expect(JOB?.steps.map((s) => s.run)).toContain(
      "node node_modules/@half-built/tooling/src/test-kit/screen-readers/runner-setup.mjs ${{ matrix.reader }}",
    );

    expect(read(`${WORKFLOWS}ci.yml`)).not.toContain("@guidepup/setup@");
  });

  it("runs the kit's config and consent flows", () => {
    expect(read("site/sr/playwright.config.ts")).toContain(
      "@half-built/tooling/test-kit/screen-readers/config.mjs",
    );

    expect(read("site/sr/consent.sr.ts")).toMatch(
      /from "@half-built\/tooling\/test-kit\/screen-readers\/consent-flows\.mjs";\s+consentFlows\(/,
    );
  });

  it("pins @playwright/test to the workspace's playwright", () => {
    expect(devDeps("site/package.json")["@playwright/test"]).toBe(
      devDeps("package.json").playwright,
    );
  });
});
