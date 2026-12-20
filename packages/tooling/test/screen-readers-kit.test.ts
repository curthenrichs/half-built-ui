import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  countSaid,
  listen,
  normalize,
  says,
} from "../src/test-kit/screen-readers/phrases.mjs";
import { defineScreenReaderConfig } from "../src/test-kit/screen-readers/config.mjs";
import { CONSENT_COPY } from "../src/test-kit/screen-readers/consent-flows.mjs";
import {
  GUIDEPUP_SETUP,
  setupPlan,
} from "../src/test-kit/screen-readers/runner-setup.mjs";

/* The screen-reader kit ships as plain .mjs with hand-written .d.mts
   types (Playwright will not transform TypeScript under node_modules),
   so these checks hold the halves together and the kit to the
   components it drives. The runs themselves need a real reader and
   happen in the screen-readers job in ci.yml. */

const kit = new URL("../src/test-kit/screen-readers/", import.meta.url);
const read = (url: URL): string => readFileSync(url, "utf-8");

const exportsOf = (source: string): string[] =>
  [...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)]
    .map((m) => m[1])
    .sort();

describe("screen-reader kit: types", () => {
  const modules = readdirSync(kit).filter((f) => f.endsWith(".mjs"));

  it.each(modules)("%s has a .d.mts with the same exports", (file) => {
    const types = read(new URL(file.replace(/\.mjs$/, ".d.mts"), kit));

    expect(exportsOf(types)).toEqual(exportsOf(read(new URL(file, kit))));
  });
});

describe("screen-reader kit: phrases", () => {
  it("matches loosely: case, punctuation and apostrophes", () => {
    expect(normalize("You’ve allowed all cookies.")).toBe(
      "youve allowed all cookies",
    );

    expect(says("Youve, allowed ALL cookies!", "You've allowed")).toBe(true);
    expect(says("All cookies, button", "all cookies", "button")).toBe(true);
    expect(says("All cookies, link", "all cookies", "button")).toBe(false);

    expect(
      countSaid(["Saved.", "Your cookie settings were saved.", "x"], "saved"),
    ).toBe(2);
  });

  it("listen records each change of phrase and stops when heard", async () => {
    const phrases = ["a", "a", "b", "Your cookie settings were saved."];
    let i = 0;

    const r = await listen(
      () => Promise.resolve(phrases[Math.min(i++, phrases.length - 1)]),
      ["your cookie settings were saved"],
      5000,
    );

    expect(r.heard).toBe(true);
    expect(r.reads).toBe(4);

    expect(r.timeline.map((t) => t.phrase)).toEqual([
      "a",
      "b",
      "Your cookie settings were saved.",
    ]);
  });

  it("listen counts read errors and gives up at the timeout", async () => {
    const r = await listen(() => Promise.reject(new Error("no")), ["x"], 200);

    expect(r.heard).toBe(false);
    expect(r.readErrors).toBeGreaterThan(0);
  });
});

describe("screen-reader kit: consent copy", () => {
  const component = (name: string): string =>
    read(new URL(`../../astro/src/components/${name}.astro`, import.meta.url));

  const defaultOf = (source: string, prop: string): string | undefined =>
    new RegExp(`^\\s*${prop} = "([^"]*)",$`, "m").exec(source)?.[1];

  it("matches the ConsentBanner and ConsentSettings defaults", () => {
    const banner = component("ConsentBanner");
    const settings = component("ConsentSettings");

    expect(CONSENT_COPY).toEqual({
      skipLabel: defaultOf(banner, "skipLabel"),
      allLabel: defaultOf(banner, "allLabel"),
      allDone: defaultOf(banner, "allDone"),
      hideLabel: defaultOf(banner, "hideLabel"),
      onLabel: defaultOf(settings, "onLabel"),
      saveLabel: defaultOf(settings, "saveLabel"),
      savedLine: defaultOf(settings, "savedLine"),
    });
  });
});

describe("screen-reader kit: config", () => {
  const config = defineScreenReaderConfig({ port: 4400 });

  it("runs NVDA in Chromium and VoiceOver in WebKit, one at a time", () => {
    expect(
      config.projects?.map((p) => [p.name, p.use?.defaultBrowserType]),
    ).toEqual([
      ["nvda", "chromium"],
      ["voiceover", "webkit"],
    ]);

    expect(config.workers).toBe(1);
    expect(config.retries).toBe(1);
    expect(config.testMatch).toBe("*.sr.ts");
  });

  it("serves the consumer's preview on its own port, never a stray one", () => {
    expect(config.use?.baseURL).toBe("http://localhost:4400");

    expect(config.webServer).toMatchObject({
      command: "npx astro preview --port 4400",
      cwd: "..",
      url: "http://localhost:4400/",
      reuseExistingServer: false,
    });
  });
});

describe("screen-reader kit: runner setup", () => {
  const npx = ["npx", "--yes", GUIDEPUP_SETUP];

  it("pins one @guidepup/setup release", () => {
    expect(GUIDEPUP_SETUP).toMatch(/^@guidepup\/setup@\d+\.\d+\.\d+$/);
  });

  it("on a Mac runner: setup with one retry and a recording, install, hot corners off", () => {
    const plan = setupPlan("voiceover", { platform: "darwin" });
    const setup = [...npx, "setup", "--ci", "--macos-record"];

    expect(plan[0]).toEqual([setup, setup]);
    expect(plan[1]).toEqual([[...npx, "install", "voiceover"]]);

    const rest = plan.slice(2).map(([cmd]) => cmd.join(" "));

    for (const corner of ["tl", "tr", "bl", "br"]) {
      expect(rest).toContain(
        `defaults write com.apple.dock wvous-${corner}-corner -int 1`,
      );
    }

    expect(rest.slice(-2)).toEqual(["killall Dock", "sleep 5"]);
  });

  it("on a Windows runner: setup and install only", () => {
    const setup = [...npx, "setup", "--ci"];

    expect(setupPlan("nvda", { platform: "win32" })).toEqual([
      [setup, setup],
      [[...npx, "install", "nvda"]],
    ]);
  });

  it("on a desktop: interactive setup, no retry, hot corners left alone", () => {
    expect(
      setupPlan("voiceover", { desktop: true, platform: "darwin" }),
    ).toEqual([[[...npx, "setup"]], [[...npx, "install", "voiceover"]]]);
  });

  it("refuses a reader it does not know", () => {
    expect(() => setupPlan("jaws")).toThrow(/nvda, voiceover/);
  });

  /* Through the workspace link, as the ui's workflow calls it: the
     script must run when node is given the linked path, not stay
     silent because the path is not the module's own. */
  it("runs as a script through node_modules", () => {
    const script = new URL(
      "../../../node_modules/@half-built/tooling/src/test-kit/screen-readers/runner-setup.mjs",
      import.meta.url,
    );

    const r = spawnSync(process.execPath, [fileURLToPath(script), "jaws"], {
      encoding: "utf-8",
    });

    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("the reader is one of nvda, voiceover");
  });
});
