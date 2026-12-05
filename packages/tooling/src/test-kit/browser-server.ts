/* One preview server and one headless Chrome for a consumer's browser
   suites. Adapted from a single-repo test helper:
   that helper imported its Chrome finder from a sibling script, which
   existed because that repo keeps a repo-wide scripts/ directory shared
   by more than one tool. The tooling package has no such directory of
   its own to point at, so findChrome is inlined below instead of adding
   a sixth file outside the brief's five; its CHROME_CANDIDATES search
   order carried over from that helper, with the macOS paths added
   afterward for consumers off Windows and Linux CI. Everything else
   here is the original: one definition of spawn, wait, launch, and
   kill, so a consumer's suites do not each carry their own drifted
   copy. */
import { existsSync } from "node:fs";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "puppeteer-core";

const CHROME_CANDIDATES = [
  /* CHROME_PATH wins when set, for environments this list cannot know. */
  process.env.CHROME_PATH ?? "",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  `${process.env.LOCALAPPDATA ?? ""}/Google/Chrome/Application/chrome.exe`,
  /* ubuntu-latest CI runners ship Chrome here. */
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  /* macOS */
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

/** Absolute path to a local Chrome; throws naming every path checked. */
export function findChrome(): string {
  const chrome = CHROME_CANDIDATES.find((p) => p && existsSync(p));

  if (chrome == null || chrome === "") {
    throw new Error(
      `Chrome not found; checked: ${CHROME_CANDIDATES.filter(Boolean).join(", ")}`,
    );
  }

  return chrome;
}

/* astro preview binds "localhost" to whichever address the resolver
   hands it first, and Node's fetch may resolve it differently: in a
   container the server can sit on ::1 alone while fetch tries
   127.0.0.1. Every probe asks all three, so the kit sees the server
   wherever it bound; browsers resolve localhost to both on their own. */
const LOOPBACKS = ["localhost", "127.0.0.1", "[::1]"];

function loopbackUrls(port: number, path: string): string[] {
  return LOOPBACKS.map((host) => `http://${host}:${port}${path}`);
}

async function probe(url: string): Promise<Response | undefined> {
  try {
    return await fetch(url);
  } catch {
    return undefined;
  }
}

/* The first answer from any loopback address, or undefined. */
async function firstAnswer(urls: string[]): Promise<Response | undefined> {
  for (const url of urls) {
    const res = await probe(url);
    if (res) return res;
  }

  return undefined;
}

async function waitForServer(
  port: number,
  path: string,
  proc: ChildProcess,
  tries = 60,
): Promise<void> {
  const url = `http://localhost:${port}${path}`;

  for (let i = 0; i < tries; i++) {
    if (proc.exitCode != null) {
      throw new Error(
        `preview server exited with code ${proc.exitCode} (see stderr above)`,
      );
    }

    const res = await firstAnswer(loopbackUrls(port, path));

    if (res?.status === 404) {
      /* The server is up but the page is not where the suite thinks:
         fail now and name the likely cause instead of timing out. */
      throw new Error(
        `server is up but ${url} is 404; did the route or slug change?`,
      );
    }

    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }

  throw new Error(`preview server never answered at ${url}`);
}

/* Serves dist on `port` and resolves once `readyPath` answers 200.
   The port must be OURS: a stale preview (a suite's own leak, or some
   other tooling session) would answer the wait and the tests would
   validate a server this run does not control. Chrome is located
   before the spawn so a machine without one fails before it has a
   server to clean up; a suite that drives its own browsers (Playwright,
   say, in an image with no Chrome) passes requireChrome: false. */
export async function startPreview(
  port: number,
  readyPath: string,
  { requireChrome = true }: { requireChrome?: boolean } = {},
): Promise<ChildProcess> {
  if (requireChrome) findChrome();
  const origin = `http://localhost:${port}`;

  if (await firstAnswer(loopbackUrls(port, "/"))) {
    throw new Error(
      `something already serves ${origin}; kill it before running the browser suites`,
    );
  }

  /* Started through the guard, which stops the server when this process
     dies without stopping it (an interrupted run). stdin is the pipe the
     guard watches; stderr is inherited so a failed spawn (missing dist,
     bad flag) is loud instead of a silent 30 s timeout. detached: on
     POSIX the guard leads a process group we can kill whole; on Windows
     a child that is not detached dies with its parent, before it could
     stop the server. */
  const guard = fileURLToPath(new URL("./preview-guard.mjs", import.meta.url));

  const server = spawn(
    process.execPath,
    [guard, "npx", "astro", "preview", "--port", String(port)],
    {
      stdio: ["pipe", "ignore", "inherit"],
      detached: true,
      windowsHide: true,
    },
  );

  try {
    await waitForServer(port, readyPath, server);
  } catch (err) {
    /* A server that is up but wrong (404) or slow past the wait is
       still running; the caller never receives it to stop, so stop it
       here or it holds the port for the next run. */
    stopPreview(server);
    throw err;
  }

  return server;
}

/* The server runs under the guard and a shell; kill the whole tree. Safe
   to call when the spawn itself failed, so no orphan keeps the port. */
export function stopPreview(server: ChildProcess | undefined): void {
  if (server?.pid == null) return;

  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    try {
      process.kill(-server.pid, "SIGTERM"); // negative pid: the detached group
    } catch {
      /* already gone */
    }
  }
}

/* CI runners restrict the user namespaces Chrome's sandbox needs; the
   runner is already a throwaway VM. It also has no GPU, so WebGL there
   is SwiftShader on a couple of vCPUs; a canvas- or WebGL-driven
   consumer should account for that fallback path the way a canvas- or
   WebGL-heavy feature must, or a timeout there usually means the
   lighter path stopped engaging, not that the assertion is slow.
   scrollbars: true keeps real scrollbars. Puppeteer's headless defaults
   hide them, so a layout that only breaks when a scrollbar takes width
   (a modal's own scrollbar on a classic-scrollbar desktop) cannot fail
   without it. Off by default, so every other suite measures as before. */
export async function launchChrome(
  opts: { scrollbars?: boolean } = {},
): Promise<Browser> {
  /* puppeteer-core is neither a dependency nor a declared peer of this
     package (a declared peer made clean installs fail to resolve): a
     consumer who runs the browser suites without installing it hits a
     bare "Cannot find package" from Node, several frames below their
     own test. Naming the fix here only when puppeteer-core itself is
     the missing package, which Node quotes in the message; a missing
     package inside an installed puppeteer-core is quoted by its own
     name and, like any other failure, rethrows untouched. */
  let puppeteer: typeof import("puppeteer-core");

  try {
    puppeteer = await import("puppeteer-core");
  } catch (err) {
    const { code, message } = (err ?? {}) as {
      code?: string;
      message?: string;
    };

    if (
      code !== "ERR_MODULE_NOT_FOUND" ||
      !(message ?? "").includes("'puppeteer-core'")
    ) {
      throw err;
    }

    throw new Error(
      "the test kit's browser helpers need puppeteer-core installed by the consumer (tested with 25.x)",
      { cause: err },
    );
  }

  return puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    ...(opts.scrollbars ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {}),
    args: [
      /* A desktop pointer, stated at launch. Headless Chrome on a CI
         runner with no input devices reports (hover: none) and
         (pointer: none); anything gated on a hover/pointer media query
         (a hover-triggered tooltip component is one example) then correctly declines
         to mount, which can pass locally and fail on the runner. CDP's
         Emulation.setEmulatedMedia hover/pointer features are ignored
         by Chrome (probed both directions), so the only lever is
         Blink's own settings: hover type 2 = hover, pointer type 4 =
         fine. Launching with the "none" values (1) reproduces the
         runner failure exactly on a laptop. Touch emulation from
         setViewport({ hasTouch }) still flips these per page, so
         phonePage below keeps proving the no-hover path. */
      "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
      ...(process.env.CI ? ["--no-sandbox", "--disable-setuid-sandbox"] : []),
    ],
  });
}

/* One throwaway page load, for a suite's beforeAll. A fresh Chrome
   pays for its first render (fonts, compile caches, the preview's own
   first responses) inside whichever test opens a page first, and on a
   CI runner that has pushed a first test past vitest's 5s budget while
   every later test took about one second (half-built-ui #569, twice in
   one run). beforeAll's own budget absorbs it instead. */
export async function warmUp(browser: Browser, url: string): Promise<void> {
  const p = await browser.newPage();

  try {
    await p.goto(url, { waitUntil: "networkidle0" });
  } finally {
    await p.close();
  }
}

/* Paints and scrolls settle at once: no transition or animation leaves
   a color or a box mid-flight when a test reads it, and no smooth
   scroll is still moving when a test measures a box and clicks it. A
   focus() scrolls smoothly under the house scroll-behavior, and on a
   loaded CI runner that scroll carried the page 269px past where
   Puppeteer had aimed, so the click landed on the text above the
   button (CI, 2026-12-01). Every browser suite stops motion through
   stopMotion, after each navigation, since a new document drops it. */
export const NO_MOTION =
  "html { scroll-behavior: auto !important; } *, *::before, *::after { transition: none !important; animation: none !important; }";

export async function stopMotion(p: Page): Promise<void> {
  await p.addStyleTag({ content: NO_MOTION });
}

/* A desktop-class page. The pointer itself is a launch setting (see
   launchChrome); this is the viewport, and the one place desktop pages
   are opened so a consumer's suites cannot drift. */
export async function desktopPage(
  browser: Browser,
  width = 1280,
  height = 900,
): Promise<Page> {
  const p = await browser.newPage();
  await p.setViewport({ width, height });
  return p;
}

/* A phone-class page: iPhone width and touch. hasTouch is what flips
   (hover: none) and (pointer: coarse) on, per page, over the launch
   setting; it is the reason a touch test proves the no-hover path. */
export async function phonePage(
  browser: Browser,
  width = 390,
  height = 664,
): Promise<Page> {
  const p = await browser.newPage();

  await p.setViewport({
    width,
    height,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  return p;
}
