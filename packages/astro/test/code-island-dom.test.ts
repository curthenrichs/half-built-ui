// @vitest-environment jsdom
/* DOM runtime test for the code island decorator (the phase-1 carry-over).
   Everything else in the suite asserts built HTML; this exercises the
   client-side behavior the build output cannot show: bar insertion, label
   composition, and the copy button's state machine. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountCodeIslands } from "../src/scripts/code-island";

const PAGE = `
  <main class="prose">
    <div data-code-filename="demo.py"><pre class="astro-code" data-language="python"><code>print("hi")</code></pre></div>
    <pre id="plain" class="astro-code" data-language="basic"><code>PAUSE 20</code></pre>
  </main>
  <pre id="outside" class="astro-code" data-language="js"><code>nope</code></pre>`;

function clickCopy(index: number): HTMLButtonElement {
  const btn = document.querySelectorAll<HTMLButtonElement>(".code-copy")[index];
  btn.click();
  return btn;
}

/* The click handler is async (one await on the clipboard promise); a few
   microtask turns settle it without touching the fake timer clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe("code island decorator (DOM runtime)", () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("decorates blocks inside prose and leaves others alone", () => {
    mountCodeIslands(document);
    expect(document.querySelectorAll(".code-island-bar").length).toBe(2);
    const before = document.getElementById("outside")?.previousElementSibling;
    expect(before?.classList.contains("code-island-bar")).toBe(false);
  });

  it("labels carry filename and language when present, language alone otherwise", () => {
    mountCodeIslands(document);

    const labels = [
      ...document.querySelectorAll(".code-island-bar > span:first-child"),
    ].map((s) => s.textContent);

    expect(labels[0]).toBe("demo.py · python");
    expect(labels[1]).toBe("basic");
  });

  it("copy button writes the block text and shows COPIED, then resets", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mountCodeIslands(document);
    const btn = clickCopy(1);
    await settle();
    expect(btn.textContent).toBe("COPIED");
    expect(writeText).toHaveBeenCalledWith("PAUSE 20");
    vi.advanceTimersByTime(1500);
    expect(btn.textContent).toBe("COPY");
  });

  it("copy button shows FAILED when the clipboard rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mountCodeIslands(document);
    const btn = clickCopy(0);
    await settle();
    expect(btn.textContent).toBe("FAILED");
  });

  /* The status line goes through announce() (core/dom.ts): the outcome
     is written once it is known, and the region is never emptied on the
     way, since a reader can speak the clear as a blank and drop the
     words after it. */
  it("announces the copy outcome through a status region, and keeps it after the button resets", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mountCodeIslands(document);
    const status = document.querySelector('.code-island-bar [role="status"]');
    expect(status?.classList.contains("screen-reader-text")).toBe(true);
    const btn = clickCopy(0);
    await settle();
    expect(status?.textContent).toBe("COPIED");
    vi.advanceTimersByTime(1500);
    expect(btn.textContent).toBe("COPY");
    expect(status?.textContent).toBe("COPIED");
  });

  it("announces a failed copy through the same status region", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mountCodeIslands(document);
    const status = document.querySelector('.code-island-bar [role="status"]');
    clickCopy(0);
    await settle();
    expect(status?.textContent).toBe("FAILED");
  });

  it("a repeat copy changes the status without ever emptying it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mountCodeIslands(document);
    const status = document.querySelector('.code-island-bar [role="status"]');
    const btn = clickCopy(0);
    await settle();
    expect(status?.textContent).toBe("COPIED");

    btn.click();
    expect(status?.textContent).toBe("COPIED");
    await settle();
    expect(status?.textContent).toBe("COPIED ");
  });

  it("destroy after a copy leaves no timer behind", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const handle = mountCodeIslands(document);
    clickCopy(0);
    await settle();

    handle.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("mounting twice decorates each pre once (claim guards the second pass)", () => {
    mountCodeIslands(document);
    mountCodeIslands(document);
    expect(document.querySelectorAll(".code-island-bar").length).toBe(2);

    for (const pre of document.querySelectorAll(".prose pre.astro-code")) {
      expect(pre.hasAttribute("data-island-code")).toBe(true);
    }
  });

  it("destroy removes the bars and the claim", () => {
    const handle = mountCodeIslands(document);
    expect(document.querySelectorAll(".code-island-bar").length).toBe(2);
    handle.destroy();
    expect(document.querySelectorAll(".code-island-bar").length).toBe(0);

    for (const pre of document.querySelectorAll(".prose pre.astro-code")) {
      expect(pre.hasAttribute("data-island-code")).toBe(false);
    }
  });

  it("custom copy labels appear on the button through a click cycle", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    mountCodeIslands(document, {
      copy: { copy: "GET", copied: "GOT IT", failed: "NOPE" },
    });

    const btn = document.querySelectorAll<HTMLButtonElement>(".code-copy")[0];
    expect(btn.textContent).toBe("GET");
    btn.click();
    await settle();
    expect(btn.textContent).toBe("GOT IT");
    vi.advanceTimersByTime(1500);
    expect(btn.textContent).toBe("GET");
  });
});

describe("code island theme toggle", () => {
  const KEY = "test-code-theme";
  let handle: { destroy(): void } | undefined;

  beforeEach(() => {
    document.body.innerHTML = PAGE;
    delete document.documentElement.dataset.codeTheme;
    localStorage.clear();
  });

  afterEach(() => {
    handle?.destroy();
    handle = undefined;
  });

  const toggles = () => [
    ...document.querySelectorAll<HTMLButtonElement>(
      ".code-island-bar .code-theme",
    ),
  ];

  it("each bar holds the toggle beside COPY, grouped at the end, both in COPY's style", () => {
    handle = mountCodeIslands(document, { codeTheme: { storageKey: KEY } });

    for (const bar of document.querySelectorAll(".code-island-bar")) {
      const tools = bar.querySelector(":scope > .code-island-tools");
      expect(tools, "a tools group").not.toBeNull();

      expect([...(tools?.children ?? [])].map((c) => c.className)).toEqual([
        "code-tool code-copy",
        "code-tool code-theme mode-toggle",
      ]);

      const toggle = tools?.querySelector(".code-theme");
      expect(toggle?.getAttribute("type")).toBe("button");
      expect(toggle?.querySelector(".mode-toggle-moon svg")).not.toBeNull();
      expect(toggle?.querySelector(".mode-toggle-sun svg")).not.toBeNull();
    }
  });

  it("a press flips every code box, relabels every toggle, and stores the choice", () => {
    handle = mountCodeIslands(document, { codeTheme: { storageKey: KEY } });

    expect(toggles().map((t) => t.getAttribute("aria-label"))).toEqual([
      "Switch code to light",
      "Switch code to light",
    ]);

    toggles()[1]?.click();

    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(localStorage.getItem(KEY)).toBe("light");

    expect(toggles().map((t) => t.getAttribute("aria-label"))).toEqual([
      "Switch code to dark",
      "Switch code to dark",
    ]);

    toggles()[0]?.click();

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );

    expect(localStorage.getItem(KEY)).toBe("dark");
  });

  it("leaves the site theme alone", () => {
    document.documentElement.dataset.theme = "dark";
    handle = mountCodeIslands(document, { codeTheme: { storageKey: KEY } });
    toggles()[0]?.click();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.codeTheme).toBe("light");
    delete document.documentElement.dataset.theme;
  });

  it("takes custom labels", () => {
    handle = mountCodeIslands(document, {
      codeTheme: {
        storageKey: KEY,
        labels: { dark: "Code: light", light: "Code: dark" },
      },
    });

    expect(toggles()[0]?.getAttribute("aria-label")).toBe("Code: light");
  });

  it("still flips for the page without a storage key", () => {
    handle = mountCodeIslands(document);
    toggles()[0]?.click();
    expect(document.documentElement.dataset.codeTheme).toBe("light");
    expect(localStorage.length).toBe(0);
  });

  it("destroy removes the toggles and stops following other tabs", () => {
    handle = mountCodeIslands(document, { codeTheme: { storageKey: KEY } });
    handle.destroy();
    handle = undefined;

    expect(toggles()).toHaveLength(0);
    localStorage.setItem(KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));

    expect(document.documentElement.hasAttribute("data-code-theme")).toBe(
      false,
    );
  });
});
