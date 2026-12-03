/* A preview must not outlive the run that started it. Nothing is mocked:
   a stand-in runner starts the guard around a stand-in server and is
   then killed outright, as an interrupted suite is, so no exit handler
   of its own can run. */
import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const GUARD = fileURLToPath(
  new URL("../src/test-kit/preview-guard.mjs", import.meta.url),
);

const dir = mkdtempSync(join(tmpdir(), "half-built-guard-"));
const started: ChildProcess[] = [];

afterEach(() => {
  for (const proc of started) proc.kill("SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;

      probe.close(() => {
        resolve(port);
      });
    });
  });
}

async function answers(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${String(port)}/`)).ok;
  } catch {
    return false;
  }
}

async function until(port: number, up: boolean): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    if ((await answers(port)) === up) return true;
    await new Promise((done) => setTimeout(done, 100));
  }

  return false;
}

describe("preview guard", () => {
  it("stops the server when the process that started it is killed", async () => {
    const port = await freePort();
    const server = join(dir, "server.mjs");
    const runner = join(dir, "runner.mjs");

    writeFileSync(
      server,
      `import { createServer } from "node:http";
       createServer((_, res) => res.end("up")).listen(${String(port)}, "127.0.0.1");`,
    );

    writeFileSync(
      runner,
      `import { spawn } from "node:child_process";
       spawn(process.execPath, ${JSON.stringify([GUARD, "node", server])}, {
         stdio: ["pipe", "ignore", "inherit"],
         detached: true,
         windowsHide: true,
       });
       setInterval(() => {}, 1000);`,
    );

    const proc = spawn(process.execPath, [runner], { stdio: "inherit" });

    started.push(proc);

    expect(await until(port, true), "the server came up").toBe(true);

    proc.kill("SIGKILL");

    expect(await until(port, false), "the server went down").toBe(true);
  });
});
