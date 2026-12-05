/* Demo coverage: the ui site shows everything a consumer can use. The
   Components section is grouped one level deep, the Patterns table
   names every class patterns.css defines, the Colors table lists every
   role the light theme defines, the other token tables list every
   public token, the primitives table shows each color,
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
  warmUp,
  desktopPage,
  phonePage,
  stopMotion,
} from "@half-built/tooling/test-kit/browser-server.ts";
import sharp from "sharp";
import { COMPONENT_GROUPS, SECTIONS, SECTION_TOC } from "../src/data/sections";
import {
  BREAKPOINTS,
  INTERNAL_TOKENS,
  MOTION,
  SPACING_AND_SIZES,
  STACKING,
  STROKES_AND_SHADOWS,
} from "../src/data/tokens";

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

/* Every color role the light theme defines (the --stroke roles are
   widths). */
function lightRoles(): string[] {
  return [...css("tokens/theme-light.css").matchAll(/^ {4}(--[a-z0-9-]+):/gm)]
    .map((m) => m[1])
    .filter((r) => r !== "" && !r.startsWith("--stroke"));
}

/* Every token the sheets define on :root, with the value written
   there, plus the custom-media breakpoints. */
function tokenValues(): Map<string, string> {
  const values = new Map<string, string>();

  for (const sheet of ["tokens/primitives.css", "tokens/theme-light.css"]) {
    for (const m of css(sheet).matchAll(/^ {4}(--[a-z0-9-]+):([^;]+);/gm)) {
      values.set(m[1], m[2].trim().replace(/\s+/g, " "));
    }
  }

  for (const m of css("tokens/breakpoints.css").matchAll(
    /^@custom-media (--[a-z-]+) \(([^)]+)\);/gm,
  )) {
    values.set(m[1], m[2]);
  }

  return values;
}

/* The primitives whose whole value is a color. */
function colorPrimitives(): string[] {
  return [...tokenValues()]
    .filter(([, v]) => /^(#[0-9a-f]+|rgba?\([^)]*\))$/i.test(v))
    .map(([name]) => name);
}

describe.skipIf(!enabled)("demo coverage", () => {
  let server: ChildProcess | undefined;
  let browser: Browser | undefined;

  beforeAll(async () => {
    server = await startPreview(PORT, "/");
    browser = await launchChrome();
    await warmUp(browser, `${ORIGIN}/`);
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

  /* The page reads philosophy first, then from the ground up (owner,
     2026-11-30): the top-level sections render in the order SECTIONS
     gives them, each headed by its own title. */
  it("the page's sections render in story order, Philosophy first", async () => {
    const p = await open();

    const sections = await p.$$eval("main article > section[id]", (els) =>
      els.map((s) => ({
        id: s.id,
        title: s.querySelector("h2")?.textContent.trim() ?? "",
      })),
    );

    await p.close();

    expect(sections).toEqual(
      SECTIONS.map((s) => ({ id: s.id, title: s.title })),
    );

    expect(sections[0]?.id).toBe("philosophy");
  });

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

  it("each Components group shows its parts in the order COMPONENT_GROUPS gives", async () => {
    const p = await open();

    const headings = await p.$$eval("#components :is(h3, h4)", (els) =>
      els.map((e) => e.textContent.trim().replace(/\s+/g, " ")),
    );

    await p.close();

    expect(headings).toEqual(
      COMPONENT_GROUPS.flatMap((g) => [g.title, ...g.parts]),
    );
  });

  it("the Gallery part shows the image gallery, then the video one", async () => {
    const p = await open();

    const tiles = await p.evaluate(() =>
      [...document.querySelectorAll(".gallery-plates")].map((g) => {
        /* The part a gallery belongs to is the last h4 before it. */
        const part = [...document.querySelectorAll("#components h4")].findLast(
          (h) =>
            h.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING,
        );

        return {
          part: part?.id,
          video: g.querySelector("[data-yt-spot]") !== null,
        };
      }),
    );

    await p.close();

    expect(tiles).toEqual([
      { part: "gallery", video: false },
      { part: "gallery", video: true },
    ]);
  });

  it("the Footnotes heading is one level below the specimen it sits in", async () => {
    const p = await open();

    const tag = await p.$eval("#footnote-label", (e) =>
      e.tagName.toLowerCase(),
    );

    await p.close();

    expect(tag).toBe("h4");
  });

  it("the Patterns table shows inline code", async () => {
    const p = await open();

    const rows = await p.$$eval(
      'section[aria-label="Patterns"] tbody tr',
      (trs) =>
        trs.map((tr) => ({
          code: tr.cells[0].querySelector("code") !== null,
          name: tr.cells[1].textContent.trim(),
        })),
    );

    await p.close();

    expect(rows).toContainEqual({ code: true, name: ".prose code" });
  });

  /* One page, one set of headings (owner, 2026-12-01: "make sure the
     site is fully interally consistent"): a heading of the page's own
     sits in prose, has an id to link to and is followed by a sentence.
     A heading a component draws is the component's. */
  it("the page's own headings share one shape per level", async () => {
    const p = await open();

    const headings = await p.$$eval(
      "main article > section > :is(h3, h4), main article > section > .prose > :is(h2, h3, h4)",
      (els) =>
        els.map((h) => {
          const cs = getComputedStyle(h);
          const next = h.nextElementSibling;

          return {
            text: h.textContent.trim(),
            level: h.tagName,
            prose: h.closest(".prose") !== null,
            id: h.id || (h.closest("section[id]")?.id ?? ""),
            linkable: h.tagName === "H2" || h.id !== "",
            next: next?.matches(".section-intro")
              ? (next.firstElementChild?.tagName ?? "")
              : (next?.tagName ?? ""),
            look: `${cs.fontSize} ${cs.marginTop} ${cs.marginBottom} ${cs.textTransform}`,
          };
        }),
    );

    await p.close();

    expect(headings.length).toBeGreaterThan(40);

    for (const h of headings) {
      expect([h.prose, h.linkable, h.next], `${h.level} ${h.text}`).toEqual([
        true,
        true,
        "P",
      ]);
    }

    const looks = new Map<string, Set<string>>();

    for (const h of headings) {
      looks.set(h.level, (looks.get(h.level) ?? new Set()).add(h.look));
    }

    for (const [level, set] of looks) {
      expect([level, set.size]).toEqual([level, 1]);
    }

    const ids = headings.map((h) => h.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  /* Screen readers navigate by headings, so the outline has to nest: a
     title a component draws sits below the part that shows it, and no
     heading skips a level. */
  it("the heading outline nests, component titles under their part", async () => {
    const p = await open();

    const outline = await p.$$eval("main :is(h1, h2, h3, h4, h5, h6)", (els) =>
      els.map((h) => ({
        text: h.textContent.trim(),
        level: Number(h.tagName.slice(1)),
        own: h.matches(
          "main article > h1, main article > section > .prose > *, #footnote-label",
        ),
      })),
    );

    await p.close();

    expect(outline.filter((h) => !h.own).length).toBeGreaterThan(10);

    const wrong: string[] = [];
    let previous = 0;
    let part = 0;

    for (const h of outline) {
      const label = `h${String(h.level)} ${h.text}`;

      if (h.level > previous + 1) wrong.push(`${label} skips a level`);
      if (h.own) part = h.level;
      else if (h.level <= part) wrong.push(`${label} is not below its part`);

      previous = h.level;
    }

    expect(wrong).toEqual([]);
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

  it.each(["foundations", "frame"])(
    "the TOC lists the headings of %s in order",
    async (id) => {
      const p = await open();

      const headings = await p.$$eval(`#${id} h3`, (els) =>
        els.map((e) => ({ id: e.id, text: e.textContent.trim() })),
      );

      await p.close();

      const children = SECTION_TOC.find((s) => s.id === id)?.children ?? [];

      expect(children.length).toBeGreaterThan(1);

      expect(headings).toEqual(
        children.map((c) => ({ id: c.id, text: c.text })),
      );
    },
  );

  it.each([
    ["Strokes and shadows", STROKES_AND_SHADOWS],
    ["Spacing and sizes", SPACING_AND_SIZES],
    ["Motion", MOTION],
    ["Stacking", STACKING],
    ["Breakpoints", BREAKPOINTS],
  ])(
    "the %s table lists its tokens with the sheet's values",
    async (label, entries) => {
      const p = await open();

      const rows = await p.$$eval(
        `#foundations section[aria-label="${label}"] tbody tr`,
        (trs) =>
          trs.map((tr) => ({
            name: tr.querySelector("[data-token]")?.textContent.trim(),
            value: tr.querySelector("[data-token-value]")?.textContent.trim(),
          })),
      );

      await p.close();

      const values = tokenValues();

      expect(rows).toEqual(
        entries.map((e) => ({ name: e.name, value: values.get(e.name) })),
      );
    },
  );

  it("every token is shown or listed as internal, never both", () => {
    const listed = [
      ...STROKES_AND_SHADOWS,
      ...SPACING_AND_SIZES,
      ...MOTION,
      ...STACKING,
      ...BREAKPOINTS,
    ].map((e) => e.name);

    /* Colors and Type have their own tests. */
    const own = [...tokenValues().keys()].filter(
      (name) =>
        !lightRoles().includes(name) &&
        !colorPrimitives().includes(name) &&
        !/^--font-(size-|body$)/.test(name),
    );

    expect([...listed, ...INTERNAL_TOKENS].sort()).toEqual(own.sort());
  });

  it("the Colors table lists every light-theme role, colors with a swatch of their value", async () => {
    const roles = lightRoles();
    const p = await open();

    const rows = await p.$$eval(
      'section[aria-label="Colors"] tbody tr',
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

  it("the demo's lone trigger buttons are centered in their column", async () => {
    const p = await open();

    const offsets = await p.$$eval(
      "#components :is(.demo-consent-open, .demo-path-player)",
      (els) =>
        els.map((e) => {
          const own = e.getBoundingClientRect();
          const column = e.closest(".prose")?.getBoundingClientRect();

          if (!column) throw new Error("no column");

          return own.left + own.width / 2 - (column.left + column.width / 2);
        }),
    );

    await p.close();

    expect(offsets.length).toBe(2);
    for (const o of offsets) expect(Math.abs(o)).toBeLessThan(1);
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

  /* A bar's scale: each label's box against the bar. inset is the
     slider's half-knob, since its ticks and labels follow the knob's
     travel; a Meter's run edge to edge. */
  async function scaleBoxes(
    p: Page,
    bar: string,
  ): Promise<{
    left: number;
    width: number;
    labels: { left: number; right: number; center: number; at: number }[];
  }> {
    return p.$eval(bar, (el) => {
      const r = el.getBoundingClientRect();
      const scale = el.closest(".field, figure")?.querySelector(".scale");

      return {
        left: r.left,
        width: r.width,
        labels: [...(scale?.querySelectorAll("span") ?? [])].map((s) => {
          const b = s.getBoundingClientRect();

          return {
            left: b.left,
            right: b.right,
            center: b.left + b.width / 2,
            at: Number(s.dataset.at),
          };
        }),
      };
    });
  }

  function expectScale(
    box: Awaited<ReturnType<typeof scaleBoxes>>,
    count: number,
    inset: number,
  ): void {
    expect(box.labels.length).toBe(count);

    const first = box.labels[0];
    const last = box.labels[box.labels.length - 1];

    expect(Math.abs(first.left - box.left)).toBeLessThanOrEqual(2);

    expect(Math.abs(last.right - (box.left + box.width))).toBeLessThanOrEqual(
      2,
    );

    for (const l of box.labels.slice(1, -1)) {
      const want = box.left + inset + l.at * (box.width - 2 * inset);

      expect(Math.abs(l.center - want), JSON.stringify(l)).toBeLessThanOrEqual(
        3,
      );
    }
  }

  it("a Meter can number its ticks, and min and max labels work without segments", async () => {
    const p = await open();

    expectScale(
      await scaleBoxes(
        p,
        "#components [role='meter'][aria-label='Sample scale']",
      ),
      5,
      0,
    );

    expectScale(
      await scaleBoxes(
        p,
        "#components [role='meter'][aria-label='Sample ends']",
      ),
      2,
      0,
    );

    await p.close();
  });

  it("a slider can number its ticks under the knob's travel, and take min and max labels", async () => {
    const p = await open();

    expectScale(await scaleBoxes(p, "#field-demo-level"), 6, 8);
    expectScale(await scaleBoxes(p, "#field-demo-volume"), 2, 8);

    await p.close();
  });

  /* The last tick fell on the bar's right border and doubled it. Read
     the pixels just inside the right border against a mid-segment pixel
     of the same empty band. */
  it("no tick is drawn against the right end of a segmented bar", async () => {
    const p = await open();

    for (const sel of [
      "#components [role='meter'][aria-label='Sample empty total']",
      "#field-demo-level",
    ]) {
      const el = await p.$(sel);

      if (!el) throw new Error(`missing ${sel}`);

      await el.scrollIntoView();

      const png = await el.screenshot({ type: "png" });

      const { data, info } = await sharp(png)
        .raw()
        .toBuffer({ resolveWithObject: true });

      const px = (x: number): string => {
        const y = Math.floor(info.height / 2);
        const i = (y * info.width + x) * info.channels;

        return `${String(data[i])},${String(data[i + 1])},${String(data[i + 2])}`;
      };

      /* 2px border, then the 2px where the last tick used to sit. */
      const nearEnd = px(info.width - 4);
      const band = px(info.width - 24);

      expect(nearEnd, sel).toBe(band);
    }

    await p.close();
  });

  /* Bug report (owner, 2026-11-28): groups collapsed at phone width
     stayed hidden after the window widened to desktop, where they have
     no toggle. */
  it("footer groups collapsed on a phone show again at desktop width, and the phone defaults come back", async () => {
    /* A real window resize, not phonePage: changing Puppeteer's mobile
       emulation reloads the page, which would hide the bug. */
    const p = await open();

    await p.setViewport({ width: 390, height: 844 });
    await p.reload({ waitUntil: "networkidle0" });

    const state = (): Promise<{ open: boolean; linksShown: boolean }[]> =>
      p.$$eval(".footer-sitemap-collapsible", (ds) =>
        ds.map((d) => ({
          open: d.hasAttribute("open"),
          linksShown: [...d.querySelectorAll("a")].every(
            (a) => a.getBoundingClientRect().height > 0,
          ),
        })),
      );

    /* Close every group the way a reader would on a phone. */
    await p.$$eval(".footer-sitemap-collapsible[open]", (ds) => {
      for (const d of ds) d.removeAttribute("open");
    });

    expect((await state()).every((g) => !g.open)).toBe(true);

    await p.setViewport({ width: 1440, height: 900 });

    const desk = await state();

    expect(desk.length).toBeGreaterThan(0);
    expect(desk).toEqual(desk.map(() => ({ open: true, linksShown: true })));

    await p.setViewport({ width: 390, height: 844 });

    const phone = await p.$$eval(".footer-sitemap-collapsible", (ds) =>
      ds.map((d) => ({
        open: d.hasAttribute("open"),
        phoneOpen: d.hasAttribute("data-phone-open"),
      })),
    );

    await p.close();

    for (const g of phone) expect(g.open).toBe(g.phoneOpen);
  });

  /* Owner, 2026-11-28: the Choose File button should look like the
     search and newsletter buttons, fused into its box. */
  it("the file picker's button is the joined field's button, fused into the box", async () => {
    const p = await open();

    const look = await p.evaluate(() => {
      const file = document.querySelector(".demo-fields .field-file");
      const join = document.querySelector(".field-join-button");
      const text = document.querySelector(".demo-fields .field-input");

      if (!file || !join || !text) return null;

      const fb = getComputedStyle(file, "::file-selector-button");
      const jb = getComputedStyle(join);

      return {
        filePad: getComputedStyle(file).paddingLeft,
        left: fb.borderLeftWidth,
        right: fb.borderRightWidth === jb.borderLeftWidth,
        transform: fb.textTransform === jb.textTransform,
        tracking: fb.letterSpacing === jb.letterSpacing,
        weight: fb.fontWeight === jb.fontWeight,
        ground: fb.backgroundColor === jb.backgroundColor,
        heights: Math.abs(
          file.getBoundingClientRect().height -
            text.getBoundingClientRect().height,
        ),
      };
    });

    await p.close();

    expect(look).not.toBeNull();

    expect(look).toMatchObject({
      filePad: "0px",
      left: "0px",
      right: true,
      transform: true,
      tracking: true,
      weight: true,
      ground: true,
    });

    expect(look?.heights ?? 99).toBeLessThanOrEqual(2);
  });

  /* Owner, 2026-11-28: at the middle width the palette knob and the
     scroll-to-top button sat at different heights with different
     shadows. Both float at the same inset, with no shadow, banner shut
     and open. */
  it("at tablet width the palette knob and scroll-to-top float at one inset with one shadow rule", async () => {
    if (!browser) throw new Error("no browser (beforeAll failed)");

    for (const banner of [false, true]) {
      const p = await desktopPage(browser, 900, 800);

      await p.evaluateOnNewDocument((ask: boolean) => {
        try {
          localStorage.clear();

          if (!ask) {
            localStorage.setItem(
              "hbui-consent",
              JSON.stringify({ choice: "essential", version: 1, date: "x" }),
            );
          }
        } catch {
          /* storage unavailable */
        }
      }, banner);

      await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

      await stopMotion(p);

      await p.evaluate(() => {
        window.scrollTo(0, 3000);
      });

      await p.waitForSelector("#scroll-to-top.show");

      const m = await p.evaluate(() => {
        const knob = document.querySelector(".site-knob > summary");
        const top = document.getElementById("scroll-to-top");

        if (!knob || !top) return null;

        const k = knob.getBoundingClientRect();
        const t = top.getBoundingClientRect();

        return {
          bottoms: Math.abs(k.bottom - t.bottom),
          sides: Math.abs(k.left - (window.innerWidth - t.right)),
          knobShadow: getComputedStyle(knob).boxShadow,
          topShadow: getComputedStyle(top).boxShadow,
        };
      });

      await p.close();

      expect(m, `banner ${String(banner)}`).not.toBeNull();

      expect(m?.bottoms ?? 99, `banner ${String(banner)}`).toBeLessThanOrEqual(
        1,
      );

      expect(m?.sides ?? 99, `banner ${String(banner)}`).toBeLessThanOrEqual(1);
      expect(m?.knobShadow, `banner ${String(banner)}`).toBe(m?.topShadow);
    }
  });

  /* Owner, 2026-11-29: the banner's buttons keep the uppercase button
     type, at the system's medium button size. The cookies page's save
     button is the same button, and so are the header's nav links
     (owner, 2026-11-30). */
  it("the consent buttons, the cookies page's save and the header nav links are the medium button: same padding, size, weight and caps as Button", async () => {
    if (!browser) throw new Error("no browser (beforeAll failed)");

    const p = await desktopPage(browser);

    await p.evaluateOnNewDocument(() => {
      try {
        localStorage.clear();
      } catch {
        /* storage unavailable */
      }
    });

    await p.goto(`${ORIGIN}/`, { waitUntil: "networkidle0" });

    const looks = await p.evaluate(() => {
      const pick = (el: Element | null) => {
        if (!el) return null;

        const cs = getComputedStyle(el);

        return {
          padding: cs.padding,
          size: cs.fontSize,
          weight: cs.fontWeight,
          caps: cs.textTransform,
        };
      };

      return {
        button: pick(document.querySelector(".button-row .button")),
        choices: [
          ...document.querySelectorAll("#consent-banner [data-consent]"),
          document.querySelector("#consent-banner [data-consent-hide]"),
        ].map(pick),
        nav: [...document.querySelectorAll("#primary-menu a")].map((el) => ({
          look: pick(el),
          md: el.classList.contains("press-box-md"),
        })),
      };
    });

    await p.goto(`${ORIGIN}/cookies/`, { waitUntil: "networkidle0" });

    const save = await p.$eval(
      "[data-consent-settings] button[type=submit]",
      (el) => {
        const cs = getComputedStyle(el);

        return {
          padding: cs.padding,
          size: cs.fontSize,
          weight: cs.fontWeight,
          caps: cs.textTransform,
        };
      },
    );

    await p.close();

    expect(looks.button).not.toBeNull();
    expect(looks.choices.length).toBe(3);

    for (const c of looks.choices) expect(c).toEqual(looks.button);
    expect(save).toEqual(looks.button);
    expect(looks.nav.length).toBeGreaterThan(0);

    for (const n of looks.nav) {
      expect(n.md).toBe(true);
      expect(n.look).toEqual(looks.button);
    }
  });

  /* Owner, 2026-11-29: the video spots lost the plate frame's faded
     bracket rule and its white band. A standalone video wears the same
     frame as the Plate frame demo, property for property; inside a
     Gallery, whose own bracket frame holds the tiles, it is a tile. */
  it("a video spot wears the whole plate frame, and is a tile inside a Gallery", async () => {
    const p = await open();

    const looks = await p.evaluate(() => {
      const plate = (sel: string) => {
        const el = document.querySelector(sel);

        if (!el) return null;

        const cs = getComputedStyle(el);
        const side = getComputedStyle(el, "::before");

        return {
          borderTopWidth: cs.borderTopWidth,
          borderLeftWidth: cs.borderLeftWidth,
          paddingTop: cs.paddingTop,
          paddingLeft: cs.paddingLeft,
          backgroundColor: cs.backgroundColor,
          boxShadow: cs.boxShadow,
          /* Rendered at all, and drawn as the fading gradient. */
          fadedSide:
            side.content !== "none" &&
            side.backgroundImage.includes("gradient"),
        };
      };

      return {
        demo: plate(".demo-plate-frame .plate-frame-plate"),
        video: plate("#youtube-embed-demo > .yt-spot .plate-frame-plate"),
        tile: plate(".gallery-plates .yt-spot .plate-frame-plate"),
      };
    });

    await p.close();

    expect(looks.demo).not.toBeNull();
    expect(looks.video).toEqual(looks.demo);

    expect(looks.tile).toMatchObject({
      paddingTop: "0px",
      fadedSide: false,
      boxShadow: "none",
    });

    expect(looks.tile?.borderLeftWidth).toBe(looks.tile?.borderTopWidth);
  });

  /* The screen-reader trial (2026-11-29): "Your cookie settings were
     saved." was never spoken. Both status lines were display: none while
     empty, so the live region was not in the accessibility tree when its
     text arrived. A status line stays rendered and only its margin
     collapses when empty. */
  it.each([
    ["/cookies/", "[data-consent-saved]"],
    ["/", ".subscribe-status"],
  ])(
    "on %s the status line takes no room while empty, and only a gap above its message",
    async (path, sel) => {
      const p = await open();

      await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });

      const margins = await p.$eval(sel, (el) => {
        const read = () => {
          const s = getComputedStyle(el);

          return [s.marginTop, s.marginBottom];
        };

        /* A page may put the form in a prose column (the blog's
           newsletter page does); the demo's sits outside one. */
        if (!el.closest(".prose")) el.parentElement?.classList.add("prose");

        const empty = read();
        const height = el.getBoundingClientRect().height;

        el.textContent = "Sample message.";

        return { empty, height, message: read() };
      });

      await p.close();

      expect(margins).toEqual({
        empty: ["0px", "0px"],
        height: 0,
        message: ["10px", "0px"],
      });
    },
  );

  it("status lines stay rendered while empty, so screen readers hear what arrives", async () => {
    if (!browser) throw new Error("no browser (beforeAll failed)");

    const shown: Record<string, string> = {};

    for (const [path, sel] of [
      ["/cookies/", "[data-consent-saved]"],
      ["/", ".subscribe-status"],
    ] as const) {
      const p = await desktopPage(browser);

      await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });

      shown[sel] = await p.$eval(sel, (el) => {
        const cs = getComputedStyle(el);

        return `${el.textContent === "" ? "empty" : "text"} ${cs.display} ${el.className.includes("status-line") ? "pattern" : "own"}`;
      });

      await p.close();
    }

    expect(shown).toEqual({
      "[data-consent-saved]": "empty block pattern",
      ".subscribe-status": "empty block pattern",
    });
  });

  /* Owner, 2026-11-29: the enlarged view was capped on large screens,
     and on small ones opening it could shrink the thing. Every plate
     modal sizes against one available space, which plate-modal.ts
     measures at open and whenever the dialog's size changes: plate frame content (the video included) fills it
     at its own shape, the lightbox fills it less its own controls, and
     the player stays square inside it. Nothing scrolls. Content only
     comes out smaller than it was inline when it was larger than the
     window allows, as a tall video in a short window is. */
  const WINDOWS = [
    [390, 664, true],
    [820, 1180, false],
    [1280, 600, false],
    [1440, 900, false],
    [2560, 1440, false],
  ] as const;

  interface Opened {
    content: { w: number; h: number };
    zone: { w: number; h: number };
    dialog: { w: number; h: number };
    gutter: boolean;
    scrolls: boolean;
  }

  async function windowPage(
    w: number,
    h: number,
    phone: boolean,
    on: Browser | undefined = browser,
  ) {
    if (!on) throw new Error("no browser (beforeAll failed)");
    const p = phone ? await phonePage(on, w, h) : await desktopPage(on, w, h);

    await p.evaluateOnNewDocument(() => {
      /* Page errors, ResizeObserver's loop error among them, for any
         test that asserts there were none. */
      const w = window as unknown as { pageErrors: string[] };
      w.pageErrors = [];

      window.addEventListener("error", (e) => {
        w.pageErrors.push(e.message);
      });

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

  async function openPlate(p: Page, opener: string): Promise<void> {
    await p.$eval(opener, (el) => {
      el.scrollIntoView({ behavior: "instant", block: "center" });
      (el as HTMLElement).click();
    });

    await p.waitForSelector(".pm-dialog[open]");
    await new Promise((r) => setTimeout(r, 300));
  }

  async function enlarge(
    p: Page,
    opener: string,
    content: string,
  ): Promise<Opened> {
    await openPlate(p, opener);

    const opened = await p.evaluate((sel) => {
      const d = document.querySelector(".pm-dialog[open]");
      const z = d?.querySelector(".pm-zone");
      const c = d?.querySelector(sel);

      if (!d || !z || !c) return null;

      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      };

      /* The dialog's content box: the window less the scrollbar and
         the gutter, the most the zone may fill. */
      const ds = getComputedStyle(d);
      const px = (v: string) => Number.parseFloat(v) || 0;
      const dr = d.getBoundingClientRect();
      const zr = z.getBoundingClientRect();
      const left = dr.left + px(ds.paddingLeft);
      const top = dr.top + px(ds.paddingTop);
      const right = dr.left + d.clientWidth - px(ds.paddingRight);
      const bottom = dr.top + d.clientHeight - px(ds.paddingBottom);

      /* Owner, 2026-11-30: a gutter of 2% of each window dimension
         stays clear between the zone and the window's edges. */
      const gx = window.innerWidth * 0.02 - 1;
      const gy = window.innerHeight * 0.02 - 1;

      return {
        content: box(c),
        zone: box(z),
        dialog: { w: right - left, h: bottom - top },
        gutter:
          zr.left - dr.left >= gx &&
          dr.left + d.clientWidth - zr.right >= gx &&
          zr.top - dr.top >= gy &&
          dr.top + d.clientHeight - zr.bottom >= gy,
        scrolls:
          d.scrollHeight > d.clientHeight + 1 ||
          d.scrollWidth > d.clientWidth + 1,
      };
    }, content);

    await p.keyboard.press("Escape");
    await p.waitForSelector(".pm-dialog[open]", { hidden: true });

    if (!opened) throw new Error(`nothing opened from ${opener}`);
    return opened;
  }

  /* The zone (plate plus its padding) reaches the window's edges on one
     axis, within slack. */
  const fills = (o: Opened, slack: number): boolean =>
    o.zone.w >= o.dialog.w - slack || o.zone.h >= o.dialog.h - slack;

  for (const [w, h, phone] of WINDOWS) {
    it(`at ${String(w)}x${String(h)} plate frame content and the video enlarge to fill the window at their own shape`, async () => {
      const p = await windowPage(w, h, phone);
      const seen: Record<string, unknown> = {};

      /* A spot's corner box shows only once all cookies are allowed, so
         the videos are enlarged in that state. The stamp alone, on the
         page: no poster or player is fetched. */
      await p.evaluate(() => {
        document.documentElement.dataset.consentState = "all";
      });

      for (const [name, frame] of [
        ["sample", ".demo-plate-frame"],
        ["video", "#youtube-embed-demo > .yt-spot:not(.yt-spot-tall)"],
        ["tall", "#youtube-embed-demo > .yt-spot-tall"],
      ] as const) {
        const inline = await p.$eval(
          `${frame} [data-plate-frame-content]`,
          (el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height };
          },
        );

        const o = await enlarge(
          p,
          `${frame} .plate-frame-corner`,
          "[data-plate-frame-content]",
        );

        seen[name] = {
          gutter: o.gutter,
          scrolls: o.scrolls,
          fills: fills(o, 2),
          shape:
            Math.abs(o.content.w / o.content.h - inline.w / inline.h) < 0.01,
          smallerOnlyWhenTheWindowIs:
            o.content.w >= inline.w - 1 || fills(o, 2),
        };
      }

      await p.close();

      const ok = {
        gutter: true,
        scrolls: false,
        fills: true,
        shape: true,
        smallerOnlyWhenTheWindowIs: true,
      };

      expect(seen).toEqual({ sample: ok, video: ok, tall: ok });
    });

    it(`at ${String(w)}x${String(h)} the lightbox fills the window and the player stays square`, async () => {
      const p = await windowPage(w, h, phone);

      const gallery = await enlarge(
        p,
        ".gallery-plates a.lightbox-link",
        ".lb-viewbox",
      );

      const player = await enlarge(p, ".demo-path-player", ".pp-viewbox");

      await p.close();

      expect({
        gutter: gallery.gutter,
        scrolls: gallery.scrolls,
        fills: fills(gallery, 40),
      }).toEqual({ gutter: true, scrolls: false, fills: true });

      expect({ gutter: player.gutter, scrolls: player.scrolls }).toEqual({
        gutter: true,
        scrolls: false,
      });

      expect(Math.abs(player.content.w - player.content.h)).toBeLessThan(1);
    });
  }

  /* A caption longer than one line makes the lightbox dialog scroll a
     little. On a classic-scrollbar desktop that scrollbar narrows the
     dialog with no window resize; the space was once measured only at
     open and on resize, so the viewbox kept the wider width and sat off
     center in its plate (25px from the left rule, 10px from the right,
     at 1440x900). Headless Chrome hides scrollbars by default, so these
     run in a browser that keeps them. */
  describe("with real scrollbars", () => {
    let withBars: Browser | undefined;

    beforeAll(async () => {
      withBars = await launchChrome({ scrollbars: true });
    }, 90_000);

    afterAll(async () => {
      await withBars?.close();
    });

    const LONG =
      'a.lightbox-link[aria-label^="View full-size image: A caption longer"]';

    /* The open lightbox, read in the page. */
    const lightbox = (p: Page) =>
      p.evaluate(() => {
        const d = document.querySelector(".pm-dialog[open]");
        const plate = d?.querySelector(".pm-plate");
        const zone = d?.querySelector(".pm-zone");
        const vb = d?.querySelector(".lb-viewbox");
        const img = d?.querySelector<HTMLElement>(".lb-img");

        if (!(d instanceof HTMLElement) || !plate || !zone || !vb || !img) {
          return null;
        }

        const px = (v: string) => Number.parseFloat(v) || 0;
        const ds = getComputedStyle(d);
        const zs = getComputedStyle(zone);
        const pr = plate.getBoundingClientRect();
        const vr = vb.getBoundingClientRect();
        const dr = d.getBoundingClientRect();
        const zr = zone.getBoundingClientRect();

        return {
          scrollbar: d.offsetWidth - d.clientWidth,
          insetLeft: vr.left - pr.left,
          insetRight: pr.right - vr.right,
          sideScroll: d.scrollWidth > d.clientWidth + 1,
          plateW: px(d.style.getPropertyValue("--pm-plate-w")),
          room:
            d.clientWidth -
            px(ds.paddingLeft) -
            px(ds.paddingRight) -
            px(zs.paddingLeft) -
            px(zs.paddingRight),
          zoneLeft: zr.left - dr.left,
          zoneRight: dr.left + d.clientWidth - zr.right,
          boxH: vb.getBoundingClientRect().height,
          imgW: px(img.style.width),
          errors: (window as unknown as { pageErrors: string[] }).pageErrors,
        };
      });

    for (const [w, h] of [
      [1440, 900],
      [1024, 768],
    ] as const) {
      it(`at ${String(w)}x${String(h)} a long caption's scrollbar keeps the viewbox centered in its plate`, async () => {
        const p = await windowPage(w, h, false, withBars);
        await openPlate(p, LONG);
        const lb = await lightbox(p);
        await p.close();
        if (!lb) throw new Error("the lightbox did not open");

        // Real scrollbars, or this proves nothing: fail loudly.
        expect(lb.scrollbar).toBeGreaterThan(0);
        expect(Math.abs(lb.insetLeft - lb.insetRight)).toBeLessThanOrEqual(1);
        expect(lb.sideScroll).toBe(false);

        expect(lb.errors.filter((m) => m.includes("ResizeObserver"))).toEqual(
          [],
        );
      });
    }

    it("a step from a long caption to a short one keeps the narrower space, centered", async () => {
      const p = await windowPage(1440, 900, false, withBars);
      const first = ".gallery-plates a.lightbox-link";

      /* A gallery plate wraps its content, so its insets cannot show a
         stale width; the measured plate width against the dialog's live
         room can. The scrollbar going does not widen the space again
         (plate-modal.ts says why), so after the step the plate keeps the
         narrower width and stays centered in the wider room. */
      await p.$eval(
        first,
        (a, long) => {
          (a as HTMLElement).dataset.lbCaption =
            document.querySelector<HTMLElement>(long)?.dataset.lbCaption ?? "";
        },
        LONG,
      );

      await openPlate(p, first);
      const long = await lightbox(p);
      await p.keyboard.press("ArrowRight");
      await new Promise((r) => setTimeout(r, 300));
      const short = await lightbox(p);
      await p.close();
      if (!long || !short) throw new Error("the lightbox did not open");

      expect(long.scrollbar).toBeGreaterThan(0);
      expect(Math.abs(long.plateW - long.room)).toBeLessThanOrEqual(1);
      expect(short.scrollbar).toBe(0);
      expect(Math.abs(short.plateW - long.plateW)).toBeLessThanOrEqual(1);

      expect(Math.abs(short.zoneLeft - short.zoneRight)).toBeLessThanOrEqual(1);
    });

    /* Plate frame content keeps its shape, so a narrower stage makes it
       shorter too. Content that overflows by a few px at the wide stage
       fits once the dialog's scrollbar narrows it, and the scrollbar then
       goes; widening back on that would flip the dialog between two
       widths every frame. */
    it("content that shrinks when it narrows does not flip the stage", async () => {
      const p = await windowPage(600, 900, false, withBars);

      await openPlate(
        p,
        '.plate-frame[data-plate-label="Sample video, 16:9"] .plate-frame-corner',
      );

      const seen = await p.evaluate(async () => {
        const d = document.querySelector(".pm-dialog[open]");
        const zone = d?.querySelector(".pm-zone");
        const content = d?.querySelector("[data-plate-frame-content]");
        if (!(d instanceof HTMLElement) || !zone || !content) return null;

        const ds = getComputedStyle(d);
        const px = (v: string) => Number.parseFloat(v) || 0;

        const free =
          d.clientHeight -
          px(ds.paddingTop) -
          px(ds.paddingBottom) -
          zone.getBoundingClientRect().height;

        const block = document.createElement("div");
        block.style.height = `${String(free + 3)}px`;
        content.append(block);
        const widths: number[] = [];

        await new Promise<void>((done) => {
          const tick = () => {
            widths.push(d.clientWidth);
            if (widths.length < 20) requestAnimationFrame(tick);
            else done();
          };

          requestAnimationFrame(tick);
        });

        return {
          flips: widths.filter((v, i) => i > 0 && v !== widths[i - 1]).length,
          errors: (window as unknown as { pageErrors: string[] }).pageErrors,
        };
      });

      await p.close();
      if (!seen) throw new Error("the plate frame did not open");

      // One change is the scrollbar arriving; more is a loop.
      expect(seen.flips).toBeLessThanOrEqual(1);

      expect(seen.errors.filter((m) => m.includes("ResizeObserver"))).toEqual(
        [],
      );
    });

    /* Bug report (owner, 2026-11-30): a modal kept a wrong size after
       the browser moved to another monitor. The old, larger content
       still overflowed while a smaller window was measured, so the
       space lost a scrollbar that the new size no longer needed. A
       modal the window resizes ends at the size a fresh page opens it
       at, and so does one reopened after the window changed. */
    const MODALS = {
      "a lightbox with a long caption": LONG,
      "a gallery plate": ".gallery-plates a.lightbox-link",
      "a plate frame": ".plate-frame-corner",
      "the path player": ".demo-path-player",
    };

    const sizes = (p: Page) =>
      p.$eval(".pm-dialog[open]", (d) =>
        [".pm-plate", ".lb-viewbox", "[data-plate-frame-content]"].map(
          (sel) => {
            const r = d.querySelector(sel)?.getBoundingClientRect();
            return r ? [Math.round(r.width), Math.round(r.height)] : null;
          },
        ),
      );

    const settled = () => new Promise((r) => setTimeout(r, 400));

    for (const [name, sel] of Object.entries(MODALS)) {
      for (const [from, to] of [
        [
          [2384, 1649],
          [1784, 849],
        ],
        [
          [1484, 749],
          [2384, 1649],
        ],
        [
          [1440, 900],
          [1024, 768],
        ],
      ] as const) {
        it(`${name} fits a window resized from ${from.join("x")} to ${to.join("x")}`, async () => {
          const fresh = await windowPage(to[0], to[1], false, withBars);
          await openPlate(fresh, sel);
          await settled();
          const want = await sizes(fresh);
          await fresh.close();

          const p = await windowPage(from[0], from[1], false, withBars);
          await openPlate(p, sel);
          await settled();
          const before = await sizes(p);
          await p.setViewport({ width: to[0], height: to[1] });
          await settled();
          const resized = await sizes(p);

          await p.setViewport({ width: from[0], height: from[1] });
          await settled();

          await p.$eval(".pm-dialog[open]", (d) => {
            (d as HTMLDialogElement).close();
          });

          await p.setViewport({ width: to[0], height: to[1] });
          await openPlate(p, sel);
          await settled();
          const reopened = await sizes(p);
          await p.close();

          expect(before).not.toEqual(want);
          expect(resized).toEqual(want);
          expect(reopened).toEqual(want);
        }, 30_000);
      }
    }

    it("in a 1440x200 window the gallery viewbox keeps a usable box", async () => {
      const p = await windowPage(1440, 200, false, withBars);
      await openPlate(p, ".gallery-plates a.lightbox-link");
      const lb = await lightbox(p);
      await p.close();
      if (!lb) throw new Error("the lightbox did not open");

      // The floor (--lb-min-box), on the viewbox's border box as its other sizes are.
      expect(lb.boxH).toBeGreaterThanOrEqual(120);
      expect(lb.imgW).toBeGreaterThan(4);
    });
  });

  /* The house text carries the links, so no spot cuts it: a spot too
     small for its words grows, its image or glyph stays whole, and a
     gallery of spots keeps one size, fitted to the largest. Once all
     cookies are allowed the video's shape is all that sizes a spot. */
  it.each([1440, 1100, 900, 800, 769, 600, 390, 360, 320])(
    "every YouTube spot fits its words and keeps its shape at %ipx",
    async (width) => {
      const p = await open();

      await p.setViewport({ width, height: 900 });
      await stopMotion(p);

      const read = () =>
        p.evaluate(() => {
          const size = (el: Element) => {
            const r = el.getBoundingClientRect();

            return { w: r.width, h: r.height, top: r.top, bottom: r.bottom };
          };

          return [...document.querySelectorAll(".yt-frame")].map((frame) => {
            const mark = frame.querySelector(".yt-house-art, .yt-house-glyph");
            const text = frame.querySelector(".yt-house-text");
            const spot = frame.closest("[data-yt-spot]");
            if (!mark || !text || !spot) throw new Error("no house");

            return {
              box: size(frame),
              mark: size(mark),
              text: size(text),
              tall: spot.classList.contains("yt-spot-tall"),
              art: mark.matches(".yt-house-art"),
              gallery: spot.closest(".gallery-plates") !== null,
            };
          });
        });

      const house = await read();

      await p.evaluate(() => {
        document.documentElement.dataset.consentState = "all";
      });

      const video = await read();
      await p.close();

      expect(house).toHaveLength(5);

      for (const { box, mark, text, art } of house) {
        expect(mark.top).toBeGreaterThanOrEqual(box.top);
        expect(mark.bottom).toBeLessThanOrEqual(text.top + 1);
        expect(text.bottom).toBeLessThanOrEqual(box.bottom);
        expect(mark.h).toBeGreaterThanOrEqual(34);
        if (art) expect(mark.w / mark.h).toBeCloseTo(1.6, 1);
      }

      const tiles = house.filter((s) => s.gallery).map((s) => s.box);

      expect(tiles).toHaveLength(3);

      for (const tile of tiles) {
        expect(tile.w).toBeCloseTo(tiles[0].w, 0);
        expect(tile.h).toBeCloseTo(tiles[0].h, 0);
      }

      for (const { box, tall } of video) {
        expect(box.w / box.h).toBeCloseTo(tall ? 9 / 16 : 16 / 9, 1);
      }
    },
  );

  /* WCAG 1.4.10 reflow: a 320px window (a 1280px one at 400% zoom) loses
     nothing sideways, with each overlay open too. */
  describe.each([
    ["a 320px window", 320, 640, ""],
    [
      "text spacing (WCAG 1.4.12)",
      390,
      844,
      "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }",
    ],
    [
      "200% text (WCAG 1.4.4)",
      390,
      844,
      "html { font-size: 200% !important; }",
    ],
  ])("with %s", (_label, width, height, css) => {
    const narrow = async (path: string): Promise<Page> => {
      const p = await open(true);

      await p.setViewport({ width, height, hasTouch: true });
      await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });
      await stopMotion(p);
      if (css) await p.addStyleTag({ content: css });

      return p;
    };

    /* Whatever crosses the window's sides outside a scrolling box, and
       text cut off inside its own. */
    const sideways = (
      p: Page,
    ): Promise<{ page: number; out: string[]; cut: string[] }> =>
      p.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const modal = document.querySelector("dialog:modal");

        const boxed = (el: Element): boolean => {
          for (let a = el.parentElement; a; a = a.parentElement) {
            if (getComputedStyle(a).overflowX !== "visible") return true;
          }

          return false;
        };

        const out = [...(modal ?? document.body).querySelectorAll("*")]
          .filter((el) => {
            const r = el.getBoundingClientRect();

            return (
              r.width > 0 &&
              (r.right > width + 1 || r.left < -1) &&
              getComputedStyle(el).visibility !== "hidden" &&
              !el.closest(".screen-reader-text, .skip-link") &&
              !boxed(el)
            );
          })
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);

        const cut = [...(modal ?? document.body).querySelectorAll("*")]
          .filter((el) => {
            const s = getComputedStyle(el);

            return (
              el.clientWidth > 0 &&
              s.overflowX === "hidden" &&
              s.visibility !== "hidden" &&
              el.scrollWidth > el.clientWidth + 1 &&
              [...el.childNodes].some(
                (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
              ) &&
              !el.closest(".screen-reader-text, .skip-link")
            );
          })
          .map((el) => `${el.className}: ${el.textContent.trim()}`);

        return {
          page: document.documentElement.scrollWidth - width,
          out,
          cut,
        };
      });

    it.each([
      "/",
      "/privacy/",
      "/cookies/",
      "/accessibility/",
      "/terms/",
      "/search/",
      "/2026/09/01/sample-published/",
      "/no-such-page/",
    ])("%s reflows", async (path) => {
      const p = await narrow(path);
      const got = await sideways(p);

      await p.close();

      expect(got.page).toBeLessThanOrEqual(0);
      expect(got.out).toEqual([]);
      expect(got.cut).toEqual([]);
    });

    it.each([
      ["mobile menu", ".menu-toggle", "#primary-menu"],
      ["search flyout", ".navigation-search-icon", ".navigation-search-form"],
      ["palette", ".site-knob > summary", ".site-toolbar-body"],
      ["toc", ".toc-inline > summary", ".toc-inline-body"],
      ["popout", "[data-popout-label]", "dialog.popout[open]"],
      ["plate modal", ".plate-frame-corner", "dialog[open] .pm-plate"],
      ["path player", ".demo-path-player", "dialog[open] .pp-viewbox"],
      ["lightbox", "a.lightbox-link", "dialog[open] .lb-viewbox"],
    ])("the open %s fits", async (_, trigger, opened) => {
      const p = await narrow("/");

      await p.$eval(trigger, (el) => {
        el.scrollIntoView({ block: "center" });
        (el as HTMLElement).click();
      });

      await p.waitForSelector(opened, { visible: true, timeout: 5000 });
      await new Promise((done) => setTimeout(done, 300));

      const got = await sideways(p);

      await p.close();

      expect(got.page).toBeLessThanOrEqual(0);
      expect(got.out).toEqual([]);
      expect(got.cut).toEqual([]);
    });

    it("the consent banner fits", async () => {
      const p = await narrow("/");

      await p.evaluate(() => {
        localStorage.clear();
        document.querySelector<HTMLElement>("[data-consent-open]")?.click();
      });

      await p.waitForSelector("[data-consent-banner]", { visible: true });

      const got = await sideways(p);

      await p.close();

      expect(got.page).toBeLessThanOrEqual(0);
      expect(got.out).toEqual([]);
      expect(got.cut).toEqual([]);
    });
  });

  /* The square takes the height everything under it leaves, however
     long the caption is, and the modal does not scroll for it. */
  it.each([
    [1440, 900],
    [1024, 700],
    [390, 844],
    [320, 640],
  ])(
    "a long player caption fits the modal at %ix%i, and after a resize",
    async (width, height) => {
      const p = await open();

      await p.setViewport({ width, height });
      await p.click(".demo-path-player");
      await p.waitForSelector("dialog[open] .pp-viewbox");

      await p.evaluate(() => {
        const caption = document.querySelector(".pp-caption");

        if (!caption) throw new Error("no caption");

        caption.textContent = "A sample caption that runs long. ".repeat(14);
        document.querySelector<HTMLElement>("dialog[open] .pm-close")?.click();
      });

      await p.click(".demo-path-player");

      const read = async () => {
        await new Promise((done) => setTimeout(done, 400));

        return p.evaluate(() => {
          const dialog = document.querySelector("dialog[open]");
          const box = dialog?.querySelector(".pp-viewbox");

          if (!dialog || !box) throw new Error("not open");

          const r = box.getBoundingClientRect();

          return {
            over: dialog.scrollHeight - dialog.clientHeight,
            square: Math.abs(r.width - r.height) < 1.5,
            width: r.width,
          };
        });
      };

      const opened = await read();

      await p.setViewport({ width, height: height - 60 });

      const resized = await read();

      await p.close();

      for (const got of [opened, resized]) {
        expect(got.over).toBeLessThanOrEqual(0);
        expect(got.square).toBe(true);
        expect(got.width).toBeGreaterThan(100);
      }
    },
  );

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
