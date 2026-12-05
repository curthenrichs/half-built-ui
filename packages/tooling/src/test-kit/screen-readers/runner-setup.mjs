#!/usr/bin/env node
/* Readies a machine for the screen-reader runs, through the pinned
   @guidepup/setup CLI (the supported route; the old
   guidepup/setup-action is archived and points to it).

     node node_modules/@half-built/tooling/src/test-kit/screen-readers/runner-setup.mjs <nvda|voiceover> [--desktop]

   On a CI runner (the default):
   - `setup --ci` readies the OS for automation. On macOS that is the
     VoiceOver preferences and permissions, the step known to flake on
     hosted runners, so it gets one retry; `--macos-record` films a
     failed setup into ./recordings for the workflow's artifact.
   - `install <reader>` fetches the reader's assets.
   - On macOS, hot corners go off: the bottom-right corner opens a
     Quick Note, and it took VoiceOver's focus in the banner flow
     (half-built-ui, 2026-12-02).

   With --desktop, for a hands-on session on your own machine: setup
   runs interactive (where macOS will not let it write a permission
   itself, it says which System Settings switch to turn on), with no
   retry and no recording, and hot corners are left alone.

   Run setup under Node 24 or later: on 22 Guidepup's setup crashes
   while printing why it failed (it needs Error.isError). */
import { spawnSync } from "node:child_process";
import process from "node:process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const GUIDEPUP_SETUP = "@guidepup/setup@0.29.3";

export const READERS = ["nvda", "voiceover"];

const HOT_CORNERS = ["tl", "tr", "bl", "br"].flatMap((c) => [
  ["defaults", "write", "com.apple.dock", `wvous-${c}-corner`, "-int", "1"],
  ["defaults", "write", "com.apple.dock", `wvous-${c}-modifier`, "-int", "0"],
]);

/* The commands to run, in order. Each step is a list of alternatives:
   the next is tried only when the one before fails. */
export function setupPlan(reader, { desktop = false, platform } = {}) {
  if (!READERS.includes(reader)) {
    throw new Error(
      `runner-setup: the reader is one of ${READERS.join(", ")}; got "${String(reader)}"`,
    );
  }

  const npx = ["npx", "--yes", GUIDEPUP_SETUP];

  if (desktop) {
    return [[[...npx, "setup"]], [[...npx, "install", reader]]];
  }

  const flags = reader === "voiceover" ? ["--ci", "--macos-record"] : ["--ci"];

  const setup = [...npx, "setup", ...flags];
  const plan = [[setup, setup], [[...npx, "install", reader]]];

  if (platform === "darwin") {
    plan.push(
      ...HOT_CORNERS.map((cmd) => [cmd]),
      [["killall", "Dock"]],
      [["sleep", "5"]],
    );
  }

  return plan;
}

function main(argv) {
  const reader = argv.find((a) => !a.startsWith("--"));
  const desktop = argv.includes("--desktop");

  for (const step of setupPlan(reader, {
    desktop,
    platform: process.platform,
  })) {
    const ok = step.some(([cmd, ...args]) => {
      process.stdout.write(`> ${[cmd, ...args].join(" ")}\n`);

      /* shell: npx is npx.cmd on Windows. */
      return (
        spawnSync(cmd, args, { stdio: "inherit", shell: true }).status === 0
      );
    });

    if (!ok) process.exit(1);
  }
}

/* Run as a script, not imported. Real paths on both sides: in a
   workspace, node_modules/@half-built/tooling is a link to the package,
   so the path node was given is not the module's own. */
if (
  process.argv[1] != null &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2));
}
