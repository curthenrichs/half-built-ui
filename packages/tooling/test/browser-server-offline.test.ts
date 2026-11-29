import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  afterAll,
} from "vitest";
import type { ChildProcess } from "node:child_process";

/* The test kit's server helpers with nothing real behind them: only
   what touches the OS is mocked (spawn, spawnSync, existsSync,
   process.kill, process.platform, fetch). */
const spawned = { pid: 4545, exitCode: null as number | null };
const present = new Set<string>();

const spawnSync = vi.fn(() => ({ status: 0 }));

vi.mock("node:child_process", () => ({
  spawn: vi.fn(() => spawned),
  spawnSync: (...args: unknown[]) => spawnSync(...(args as [])),
}));

vi.mock("node:fs", () => ({ existsSync: (p: string) => present.has(p) }));

const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
const platform = Object.getOwnPropertyDescriptor(process, "platform");

function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value, configurable: true });
}

/* CHROME_CANDIDATES is read once at import, so each test that sets
   CHROME_PATH imports a fresh copy. */
async function kit() {
  vi.resetModules();

  return import("../src/test-kit/browser-server.js");
}

const savedChromePath = process.env.CHROME_PATH;
const savedLocalAppData = process.env.LOCALAPPDATA;

beforeEach(() => {
  present.clear();
  spawned.exitCode = null;
  spawnSync.mockClear();
  kill.mockClear();
  delete process.env.CHROME_PATH;
  process.env.LOCALAPPDATA = "C:/Users/test/AppData/Local";
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (platform) Object.defineProperty(process, "platform", platform);
});

afterAll(() => {
  kill.mockRestore();

  if (savedChromePath === undefined) delete process.env.CHROME_PATH;
  else process.env.CHROME_PATH = savedChromePath;

  if (savedLocalAppData === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = savedLocalAppData;
});

describe("stopPreview", () => {
  it("does nothing without a server or a pid", async () => {
    const { stopPreview } = await kit();

    stopPreview(undefined);
    stopPreview({ pid: undefined } as unknown as ChildProcess);

    expect(spawnSync).not.toHaveBeenCalled();
    expect(kill).not.toHaveBeenCalled();
  });

  it("on Windows kills the whole tree with taskkill", async () => {
    setPlatform("win32");

    const { stopPreview } = await kit();

    stopPreview(spawned as unknown as ChildProcess);

    expect(spawnSync).toHaveBeenCalledWith(
      "taskkill",
      ["/pid", "4545", "/T", "/F"],
      { stdio: "ignore" },
    );

    expect(kill).not.toHaveBeenCalled();
  });

  it("on POSIX signals the detached process group", async () => {
    setPlatform("linux");

    const { stopPreview } = await kit();

    stopPreview(spawned as unknown as ChildProcess);

    expect(kill).toHaveBeenCalledWith(-4545, "SIGTERM");
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it("on POSIX a group that is already gone does not throw", async () => {
    setPlatform("linux");

    kill.mockImplementationOnce(() => {
      throw new Error("ESRCH");
    });

    const { stopPreview } = await kit();

    expect(() => {
      stopPreview(spawned as unknown as ChildProcess);
    }).not.toThrow();
  });
});

describe("findChrome", () => {
  it("CHROME_PATH wins over every candidate", async () => {
    process.env.CHROME_PATH = "/opt/custom/chrome";
    present.add("/opt/custom/chrome");
    present.add("C:/Program Files/Google/Chrome/Application/chrome.exe");
    present.add("/usr/bin/google-chrome");

    const { findChrome } = await kit();

    expect(findChrome()).toBe("/opt/custom/chrome");
  });

  it("a CHROME_PATH that does not exist falls through to the candidates", async () => {
    process.env.CHROME_PATH = "/opt/missing/chrome";
    present.add("/usr/bin/chromium");

    const { findChrome } = await kit();

    expect(findChrome()).toBe("/usr/bin/chromium");
  });

  it("takes the first present candidate in order", async () => {
    const order = [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      "C:/Users/test/AppData/Local/Google/Chrome/Application/chrome.exe",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium-browser",
      "/usr/bin/chromium",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];

    /* Present from the back: each round adds one earlier candidate,
       which must then win. */
    for (let i = order.length - 1; i >= 0; i--) {
      present.add(order[i]);

      const { findChrome } = await kit();

      expect(findChrome(), order[i]).toBe(order[i]);
    }
  });

  it("throws naming every path checked, without an empty CHROME_PATH", async () => {
    const { findChrome } = await kit();

    expect(() => findChrome()).toThrow(
      /^Chrome not found; checked: C:\/Program Files\/Google\/Chrome\/Application\/chrome\.exe, .*\/Applications\/Chromium\.app\/Contents\/MacOS\/Chromium$/,
    );
  });
});

describe("startPreview waiting", () => {
  it("gives up after the ready wait and stops the server it spawned", async () => {
    vi.useFakeTimers();
    setPlatform("linux");

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("ECONNREFUSED"))),
    );

    const { startPreview } = await kit();
    const run = startPreview(4997, "/", { requireChrome: false });

    const settled = expect(run).rejects.toThrow(
      "preview server never answered at http://localhost:4997/",
    );

    await vi.advanceTimersByTimeAsync(60 * 500);
    await settled;

    expect(kill).toHaveBeenCalledWith(-4545, "SIGTERM");
  });

  it("fails at once, and stops the server, when the server exits", async () => {
    setPlatform("linux");
    spawned.exitCode = 1;

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("ECONNREFUSED"))),
    );

    const { startPreview } = await kit();

    await expect(
      startPreview(4997, "/", { requireChrome: false }),
    ).rejects.toThrow("preview server exited with code 1");

    expect(kill).toHaveBeenCalledWith(-4545, "SIGTERM");
  });
});
