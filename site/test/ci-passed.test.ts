/* scripts/ci-passed.mjs, run whole against a stand-in for GitHub's API:
   the release publishes only a commit whose CI run on main passed. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(
  new URL("../../scripts/ci-passed.mjs", import.meta.url),
);

const SHA = "a".repeat(40);

interface Run {
  id: number;
  head_sha: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
}

const run = (over: Partial<Run> = {}): Run => ({
  id: 1,
  head_sha: SHA,
  head_branch: "main",
  event: "push",
  status: "completed",
  conclusion: "success",
  html_url: "https://example.test/runs/1",
  ...over,
});

let server: Server;
let runs: Run[] = [];
let status = 200;
let asked: { url: string; auth: string | undefined } | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    asked = { url: req.url ?? "", auth: req.headers.authorization };
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ workflow_runs: runs }));
  });

  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
});

afterAll(() => {
  server.close();
});

function check(answer: Run[], answerStatus = 200, sha: string[] = [SHA]) {
  runs = answer;
  status = answerStatus;
  asked = undefined;
  const { port } = server.address() as AddressInfo;

  return new Promise<{ code: number; out: string }>((done) => {
    execFile(
      process.execPath,
      [SCRIPT, ...sha],
      {
        env: {
          ...process.env,
          GITHUB_API_URL: `http://127.0.0.1:${port}`,
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_TOKEN: "t0ken",
        },
      },
      (err, stdout, stderr) => {
        done({
          code: err === null ? 0 : Number(err.code),
          out: stdout + stderr,
        });
      },
    );
  });
}

describe("ci-passed", () => {
  it("passes on a successful CI run for the commit on main", async () => {
    const { code, out } = await check([run()]);
    expect(out).toContain("https://example.test/runs/1");
    expect(code).toBe(0);
  });

  it("asks for ci.yml's push runs on main for that commit, with the token", async () => {
    await check([run()]);
    const url = new URL(asked?.url ?? "", "http://x");

    expect(url.pathname).toBe(
      "/repos/owner/repo/actions/workflows/ci.yml/runs",
    );

    expect(url.searchParams.get("head_sha")).toBe(SHA);
    expect(url.searchParams.get("branch")).toBe("main");
    expect(url.searchParams.get("event")).toBe("push");
    expect(asked?.auth).toBe("Bearer t0ken");
  });

  it.each([
    ["failure", "failure"],
    ["cancelled", "cancelled"],
    ["timed_out", "timed_out"],
    ["skipped", "skipped"],
  ])("stops on a run that ended %s and names it", async (_, conclusion) => {
    const { code, out } = await check([run({ conclusion })]);
    expect(code).toBe(1);
    expect(out).toContain(`::error::`);
    expect(out).toContain(conclusion);
    expect(out).toContain("https://example.test/runs/1");
  });

  it.each(["queued", "in_progress"])(
    "stops on a run that is still %s",
    async (state) => {
      const { code, out } = await check([
        run({ status: state, conclusion: null }),
      ]);

      expect(code).toBe(1);
      expect(out).toContain("has not finished");
    },
  );

  it("stops when there is no run", async () => {
    const { code, out } = await check([]);
    expect(code).toBe(1);
    expect(out).toContain("no CI run");
  });

  it.each([
    ["another commit", { head_sha: "b".repeat(40) }],
    ["another branch", { head_branch: "dev" }],
    ["another event", { event: "workflow_dispatch" }],
  ])("does not count a run from %s", async (_, over) => {
    const { code, out } = await check([run(over)]);
    expect(code).toBe(1);
    expect(out).toContain("no CI run");
  });

  it("goes by the newest run, whatever order they come in", async () => {
    const older = run({ id: 1 });
    const newer = run({ id: 2, conclusion: "failure" });
    expect((await check([older, newer])).code).toBe(1);
    expect((await check([newer, older])).code).toBe(1);
  });

  it("stops when the API refuses", async () => {
    const { code, out } = await check([run()], 403);
    expect(code).toBe(1);
    expect(out).toContain("403");
  });

  it("stops without a commit to ask about", async () => {
    expect((await check([run()], 200, [])).code).toBe(1);
  });
});
