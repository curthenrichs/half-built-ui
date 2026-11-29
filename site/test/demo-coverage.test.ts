/* Demo coverage: the ui site shows everything a consumer can use. The
   Components section is grouped one level deep, the Patterns table
   names every class patterns.css defines, the Tokens table lists every
   role the light theme defines, the primitives table shows each color,
   and the demo's own controls look like the system's. Gated behind
   BROWSER_TESTS=1 and run through the site's test:browser script, like
   browser.test.ts. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Browser, Page } from "puppeteer-core";
import {
  startPreview,
  stopPreview,
  launchChrome,
  desktopPage,
  phonePage,
} from "@half-built/tooling/test-kit/browser-server.ts";
import { SECTION_TOC } from "../src/data/sections";

const enabled = process.env.BROWSER_TESTS === "1";
/* HB_PORT_OFFSET shifts every suite's fixed port so a second run
   (another worktree, another session) can share the machine. */
const PORT = Number(process.env.HB_PORT_OFFSET ?? 0) + 4336;
const ORIGIN = `http://localhost:${PORT}`;

const css = (path: string): string =>
  readFileSync(
    new URL(`../../packages/css/src/${path}`, import.meta.url),
    "utf-8",
  );

/* The first class of every selector that starts a rule at the layer's
   top level: the classes a consumer writes. */
function patternClasses(): string[] {
  const names = new Set<string>();

  for (const m of css("patterns.css").matchAll(/^ {2}([.:][^{]*)\{/gm)) {
    for (const sel of m[1].split(",")) {
      const first = /^\s*\.([a-z][a-z0-9-]*)/.exec(sel);

      if (first?.[1]) names.add(first[1]);
    }
  }

  return [...names].sort();
}

/* Every color role the light theme defines (--stroke is a width). */
function lightRoles(): string[] {
  return [...css("tokens/theme-light.css").matchAll(/^ {4}(--[a-z0-9-]+):/gm)]
    .map((m) => m[1])
    .filter((r) => r !== "" && r !== "--stroke");
}

describe.skipIf(!enabled)("demo coverage", () => {
  let server: ChildProcess | undefined;
  let browser: Browser | undefined;

  beforeAll(async () => {
    server = await startPreview(PORT, "/");
    browser = await launchChrome();
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    stopPreview(server);
  });

  async function open(phone = false): Promise<Page> {
    if (!browser) throw new Error("no browser (beforeAll failed)");

    const p = phone ? await phonePage(browser) : await desktopPage(browser);

    await p.evaluateOnNewDocument(() => {
      try {
        localStorage.clear();

        localStorage.setItem(
          "hbui-consent",
          JSON.stringify({ choice: "essential", version: 1, date: "x" }),
        );
      } catch {
        /* storage unavailable */
      }
    });

    await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    return p;
  }

  it("Components is grouped one level deep, and the TOC lists the groups in order", async () => {
    const p = await open();

    const headings = await p.$$eval("#components :is(h3, h4)", (els) =>
      els.map((e) => ({ tag: e.tagName.toLowerCase(), id: e.id })),
    );

    await p.close();

    const groups = headings.filter((h) => h.tag === "h3");

    const tocGroups =
      SECTION_TOC.find((s) => s.id === "components")?.children.map(
        (c) => c.id,
      ) ?? [];

    expect(groups.length).toBeGreaterThanOrEqual(5);
    expect(groups.map((g) => g.id)).toEqual(tocGroups);
    expect(headings[0]?.tag).toBe("h3");

    for (const h of headings) expect(h.id, JSON.stringify(h)).not.toBe("");
  });

  it("the Patterns table names every class patterns.css defines", async () => {
    const classes = patternClasses();
    const p = await open();

    const named = await p.$$eval(
      'section[aria-label="Patterns"] td code',
      (els) => els.map((e) => e.textContent).join(" "),
    );

    await p.close();

    expect(classes.length).toBeGreaterThan(20);

    const missing = classes.filter(
      (c) => !new RegExp(`\\.${c}(?![a-z0-9-])`).test(named),
    );

    expect(missing).toEqual([]);
  });

  it("the Tokens table lists every light-theme role, colors with a swatch of their value", async () => {
    const roles = lightRoles();
    const p = await open();

    const rows = await p.$$eval(
      'section[aria-label="Tokens"] tbody tr',
      (trs) =>
        trs.map((tr) => {
          const name = tr.querySelectorAll("td")[1].textContent.trim();
          const swatch = tr.querySelector<HTMLElement>(".palette-chip");
          const probe = document.createElement("span");

          probe.style.color = `var(${name})`;
          document.body.append(probe);

          const want = getComputedStyle(probe).color;

          probe.remove();

          return {
            name,
            swatch: swatch ? getComputedStyle(swatch).backgroundColor : null,
            want,
          };
        }),
    );

    await p.close();

    expect(roles.length).toBeGreaterThan(30);
    expect(rows.map((r) => r.name).sort()).toEqual([...roles].sort());

    for (const r of rows) expect(r.swatch, r.name).toBe(r.want);
  });

  it("the primitives table shows a swatch of each color, and its rows are one height", async () => {
    const p = await open();

    const table = await p.$eval(
      'section[aria-label="Color primitives"] table',
      (t) => {
        const cells = [...t.querySelectorAll("tbody td")]
          .filter((td) => /#[0-9a-f]{6}/i.test(td.textContent))
          .map((td) => {
            const hex = /#[0-9a-f]{6}/i.exec(td.textContent)?.[0] ?? "";
            const swatch = td.querySelector<HTMLElement>("[data-swatch]");
            const probe = document.createElement("span");

            probe.style.color = hex;
            document.body.append(probe);

            const want = getComputedStyle(probe).color;

            probe.remove();

            return {
              hex,
              got: swatch ? getComputedStyle(swatch).backgroundColor : null,
              want,
            };
          });

        const heights = [...t.querySelectorAll("tbody tr")].map((tr) =>
          Math.round(tr.getBoundingClientRect().height),
        );

        return { cells, heights };
      },
    );

    await p.close();

    expect(table.cells.length).toBeGreaterThan(20);

    for (const c of table.cells) expect(c.got, c.hex).toBe(c.want);

    expect(
      Math.max(...table.heights) - Math.min(...table.heights),
    ).toBeLessThanOrEqual(1);
  });

  it("every Meter sample has a visible caption naming it", async () => {
    const p = await open();

    const captions = await p.$$eval("#components [role='meter']", (els) =>
      els.map((m) => {
        const cap = m.closest("figure")?.querySelector("figcaption");

        return cap && cap.getBoundingClientRect().height > 0
          ? cap.textContent.trim()
          : "";
      }),
    );

    await p.close();

    expect(captions.length).toBeGreaterThanOrEqual(5);

    for (const c of captions) expect(c).not.toBe("");
  });

  it("the demo's trigger buttons are the system's Button", async () => {
    const p = await open();

    const triggers = await p.$$eval(
      "#components :is(.demo-consent-open, .demo-path-player)",
      (els) => els.map((e) => [...e.classList]),
    );

    await p.close();

    expect(triggers.length).toBe(2);

    for (const t of triggers) {
      expect(t).toEqual(expect.arrayContaining(["button", "press-box"]));
    }

    /* Button passes other attributes through, so the consent trigger
       keeps the data-consent-open hook the banner listens for. */
    const hook = await (async () => {
      const q = await open();

      const has = await q.$eval(".demo-consent-open", (e) =>
        e.hasAttribute("data-consent-open"),
      );

      await q.close();

      return has;
    })();

    expect(hook).toBe(true);
  });

  it("at phone width the Patterns table scrolls instead of crushing its columns", async () => {
    const p = await open(true);

    /* The "Used for" column holds sentences: below 200px it wraps to
       a word or two a line (102px and ten lines before the fix). */
    const box = await p.$eval('section[aria-label="Patterns"]', (s) => ({
      scrolls: s.scrollWidth > s.clientWidth,
      usedFor:
        s.querySelector("thead th:last-child")?.getBoundingClientRect().width ??
        0,
    }));

    await p.close();

    expect(box.scrolls).toBe(true);
    expect(box.usedFor).toBeGreaterThanOrEqual(200);
  });
});
