/* Accessibility-tree checks: what Chromium hands a screen reader for
   each key surface, read with page.accessibility.snapshot({ root }).
   axe (browser.test.ts) proves the markup breaks no rule; this proves
   the tree says the right thing: each control's role, its name, and
   the states that matter (a slider's value, a choice's checked, a
   field's invalid and description, the consent confirmation's live
   region). Each test asserts that meaningful subset by role and name,
   never a whole-tree golden file, so a harmless markup change does not
   fail it. Gated and run like the other browser suites (the site's
   test:browser script, after a build). */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Browser, Page, SerializedAXNode } from "puppeteer-core";
import {
  startPreview,
  stopPreview,
  launchChrome,
  warmUp,
  desktopPage,
  stopMotion,
} from "@half-built/tooling/test-kit/browser-server.ts";
import { SECTION_TOC } from "../src/data/sections";
import { CONSENT_STORAGE_KEY } from "../src/lib/consent-key";

const enabled = process.env.BROWSER_TESTS === "1";

/* HB_PORT_OFFSET shifts every suite's fixed port so a second run
   (another worktree, another session) can share the machine. */
const PORT = Number(process.env.HB_PORT_OFFSET ?? 0) + 4337;
const ORIGIN = `http://localhost:${PORT}`;

const ECOSYSTEM_FIXTURE = readFileSync(
  new URL("./fixtures/ecosystem.json", import.meta.url),
  "utf-8",
);

const ANSWERED = JSON.stringify({
  choice: "essential",
  version: 1,
  date: "2026-11-28T00:00:00.000Z",
});

/* Every Google host a YouTube embed could reach. */
const GOOGLE_HOST =
  /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|google\.com)$/;

/* The nodes a reader meets, flattened in tree order. Text runs and
   layout wrappers are left out; what stays carries a role worth
   naming. */
interface AxNode {
  role: string;
  name: string;
  value?: string | number;
  description?: string;
  checked?: boolean | "mixed";
  invalid?: string;
  required?: boolean;
  disabled?: boolean;
  modal?: boolean;
  focused?: boolean;
  expanded?: boolean;
  level?: number;
  live?: string;
}

const QUIET = new Set([
  "generic",
  "none",
  "StaticText",
  "InlineTextBox",
  "LineBreak",
  "paragraph",
  "LabelText",
  "strong",
  "emphasis",
]);

function flatten(node: SerializedAXNode | null): AxNode[] {
  if (!node) return [];
  const out: AxNode[] = [];

  if (!QUIET.has(node.role)) {
    out.push({
      role: node.role,
      name: node.name ?? "",
      ...(node.value !== undefined && { value: node.value }),
      ...(node.description && { description: node.description }),
      ...(node.checked !== undefined && { checked: node.checked }),
      ...(node.invalid && { invalid: node.invalid }),
      ...(node.required !== undefined && { required: node.required }),
      ...(node.disabled !== undefined && { disabled: node.disabled }),
      ...(node.modal !== undefined && { modal: node.modal }),
      ...(node.focused !== undefined && { focused: node.focused }),
      ...(node.expanded !== undefined && { expanded: node.expanded }),
      ...(node.level !== undefined && { level: node.level }),
      ...((node as { live?: string }).live && {
        live: (node as { live?: string }).live,
      }),
    });
  }

  for (const child of node.children ?? []) out.push(...flatten(child));
  return out;
}

function listing(nodes: AxNode[]): string {
  return nodes.map((n) => `  ${n.role} "${n.name}"`).join("\n");
}

/* The one node with this role and name, or a failure that lists what
   the tree did hold. */
/* Names compare without case: Chromium's tree reports text after
   text-transform, so an uppercase button (the medium Button size, the
   consent banner's choices) is named in capitals while its text is not. */
function one(nodes: AxNode[], role: string, name: string): AxNode {
  const hits = nodes.filter(
    (n) => n.role === role && n.name.toLowerCase() === name.toLowerCase(),
  );

  if (hits.length !== 1) {
    throw new Error(
      `${String(hits.length)} ${role} "${name}" in the tree:\n${listing(nodes)}`,
    );
  }

  return hits[0];
}

describe.skipIf(!enabled)("accessibility tree", () => {
  let browser: Browser | undefined;
  let server: ChildProcess | undefined;
  let page: Page | undefined;

  beforeAll(async () => {
    server = await startPreview(PORT, "/");
    browser = await launchChrome();
    await warmUp(browser, `${ORIGIN}/`);
  }, 90_000);

  afterAll(async () => {
    try {
      await browser?.close();
    } finally {
      stopPreview(server);
    }
  });

  afterEach(async () => {
    await page?.close();
    page = undefined;
  });

  /* A fresh page with empty storage, the ecosystem endpoint answered
     from the fixture, every Google request stubbed, and the consent
     question answered unless a test is about it. */
  async function open(
    path = "/",
    { consent = "answered" }: { consent?: "answered" | "unanswered" } = {},
  ): Promise<Page> {
    if (!browser) throw new Error("no browser (beforeAll failed)");
    const p = await desktopPage(browser);
    page = p;

    await p.evaluateOnNewDocument(
      (key: string, value: string | null) => {
        localStorage.clear();
        if (value !== null) localStorage.setItem(key, value);
      },
      CONSENT_STORAGE_KEY,
      consent === "answered" ? ANSWERED : null,
    );

    await p.setRequestInterception(true);

    p.on("request", (req) => {
      const url = req.url();

      if (url.includes("ecosystem.json")) {
        void req.respond({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: ECOSYSTEM_FIXTURE,
        });

        return;
      }

      if (GOOGLE_HOST.test(new URL(url).hostname)) {
        void req.respond({ status: 204, body: "" });
        return;
      }

      void req.continue();
    });

    await p.goto(`${ORIGIN}${path}`, { waitUntil: "networkidle0" });

    await stopMotion(p);

    return p;
  }

  async function tree(p: Page, selector: string): Promise<AxNode[]> {
    const root = await p.$(selector);
    if (!root) throw new Error(`no ${selector}`);

    return flatten(
      await p.accessibility.snapshot({ root, interestingOnly: false }),
    );
  }

  describe("consent banner", () => {
    it("open, it is a named region holding its heading, its link and the two choices", async () => {
      const p = await open("/", { consent: "unanswered" });
      const nodes = await tree(p, "[data-consent-banner]");

      expect(nodes[0]).toMatchObject({
        role: "region",
        name: "Half-Built Cookies",
      });

      expect(one(nodes, "heading", "Half-Built Cookies").level).toBe(2);
      one(nodes, "link", "View cookies");
      one(nodes, "button", "Essential only");
      one(nodes, "button", "All cookies");

      /* The status region is already in the tree, empty, so the choice
         written into it later is a change readers hear. */
      const status = nodes.filter((n) => n.role === "status");

      expect(status, listing(nodes)).toHaveLength(1);
      expect(status[0]).toMatchObject({ live: "polite" });

      expect(
        await p.$eval("[data-consent-announce]", (r) => r.textContent),
      ).toBe("");
    });

    it("confirmed, the polite status names the choice and the focused confirmation offers Hide", async () => {
      const p = await open("/", { consent: "unanswered" });

      await p.click('button[data-consent="all"]');

      /* The question stays in the tree, off screen, for a second after
         the press (see consent-banner.ts); read the tree once it goes. */
      await p.waitForSelector("[data-consent-ask]", { state: "hidden" });

      const nodes = await tree(p, "[data-consent-banner]");
      const status = nodes.filter((n) => n.role === "status");

      expect(status, listing(nodes)).toHaveLength(1);
      expect(status[0]).toMatchObject({ live: "polite" });

      expect(
        await p.$eval("[data-consent-announce]", (r) => r.textContent),
      ).toBe("You've allowed all cookies.");

      expect(
        await p.evaluate(() =>
          document.activeElement?.hasAttribute("data-consent-done"),
        ),
      ).toBe(true);

      /* The visible verb is hidden from readers, so the choice is heard
         once, from the status. */
      expect(
        await p.$eval("[data-consent-verb]", (v) => [
          v.textContent,
          v.getAttribute("aria-hidden"),
        ]),
      ).toEqual(["You've allowed all cookies.", "true"]);

      one(nodes, "link", "change your cookie settings");
      one(nodes, "button", "Hide cookie message");
      expect(nodes.some((n) => n.name === "Essential only")).toBe(false);
    });
  });

  it("the cookies settings form is a named group of two radios, the stored choice checked, and a save button", async () => {
    const p = await open("/cookies/");
    const nodes = await tree(p, "form[data-consent-settings]");

    one(nodes, "group", "Additional cookies");

    expect(one(nodes, "radio", "Allow additional cookies").checked).toBe(false);

    expect(one(nodes, "radio", "Essential only").checked).toBe(true);
    one(nodes, "button", "Save cookie settings");
  });

  describe("YouTube spot", () => {
    it("in the house state it offers the settings link and the watch link, and nothing to play", async () => {
      const p = await open();
      const nodes = await tree(p, "[data-yt-spot]");

      one(nodes, "link", "cookie settings");
      one(nodes, "link", "watch on YouTube (opens in a new tab)");
      expect(nodes.filter((n) => n.role === "button")).toEqual([]);
    });

    it("in the poster state it offers a named play button and no house links", async () => {
      const p = await open("/", { consent: "unanswered" });

      await p.click('button[data-consent="all"]');
      await p.click("[data-consent-hide]");

      const nodes = await tree(p, "[data-yt-spot]");

      const play = nodes.filter(
        (n) => n.role === "button" && n.name.startsWith("Play"),
      );

      expect(play, listing(nodes)).toHaveLength(1);
      expect(play[0].name).toContain("Sample video");
      one(nodes, "button", "Enlarge video: Sample video, 16:9");
      expect(nodes.some((n) => n.name === "cookie settings")).toBe(false);
    });
  });

  it("the toc is a navigation named Sections with one link per section, in order", async () => {
    const p = await open();
    const nodes = await tree(p, "[data-toc]");

    expect(nodes[0]).toMatchObject({ role: "navigation", name: "Sections" });

    expect(nodes.filter((n) => n.role === "link").map((n) => n.name)).toEqual(
      SECTION_TOC.flatMap((s) => [s.text, ...s.children.map((c) => c.text)]),
    );
  });

  it("the plate modal is a named modal dialog with focus on its close box", async () => {
    const p = await open();

    await p.click("#components .plate-frame-corner");
    await p.waitForSelector("dialog[open]");

    const nodes = await tree(p, "dialog[open]");

    expect(nodes[0]).toMatchObject({
      role: "dialog",
      name: "Plate frame sample",
      modal: true,
    });

    expect(one(nodes, "button", "Close").focused).toBe(true);

    one(nodes, "image", "Placeholder sample, a wide geometric figure");
  });

  it("the lightbox is a named modal dialog with focus on its close box and the image named by its caption", async () => {
    const p = await open();
    /* A gallery image, so the prev and next arrows show: they come
       before the close box in the dialog, and showModal() alone would
       focus the first of them. */
    const LINK = 'a.lightbox-link[data-lb-caption="Image one"]';

    const alt = await p.$eval(
      LINK,
      (a) => a.getAttribute("data-lb-caption") ?? "",
    );

    await p.click(LINK);
    await p.waitForSelector("dialog.lb-dialog[open]");

    const nodes = await tree(p, "dialog.lb-dialog[open]");

    expect(nodes[0]).toMatchObject({
      role: "dialog",
      name: "Image viewer",
      modal: true,
    });

    expect(one(nodes, "button", "Close image viewer").focused).toBe(true);
    expect(alt.length).toBeGreaterThan(0);
    one(nodes, "image", alt);
  });

  it("the header is the banner landmark with the Primary navigation and a collapsed Search button", async () => {
    const p = await open();
    const nodes = await tree(p, ".site-header");

    expect(nodes[0].role).toBe("banner");
    one(nodes, "navigation", "Primary");
    expect(one(nodes, "button", "Search").expanded).toBe(false);
    one(nodes, "link", "half-built-ui");
  });

  it("the footer is the contentinfo landmark whose sitemap groups are headed", async () => {
    const p = await open();
    const nodes = await tree(p, "footer.site-footer");

    expect(nodes[0].role).toBe("contentinfo");

    /* Chromium names a heading with its text-transform applied, so the
       comparison ignores case. */
    const headings = nodes
      .filter((n) => n.role === "heading")
      .map((n) => n.name.toLowerCase());

    expect(headings).toEqual(["site", "more", "rules", "ecosystem"]);

    one(nodes, "link", "Privacy");
    one(nodes, "link", "Cookies");
  });

  it("the Field set names every control, and carries required, invalid, descriptions, values and disabled", async () => {
    const p = await open();
    const nodes = await tree(p, ".demo-fields");

    expect(one(nodes, "textbox", "Full name (required)")).toMatchObject({
      required: true,
      description: "As it should appear on a badge.",
    });

    const email = one(nodes, "textbox", "Email");

    expect(email.invalid).toBe("true");
    expect(email.description).toContain("Used only for replies.");

    expect(email.description).toContain(
      "Sample error. Enter an email address.",
    );

    expect(one(nodes, "spinbutton", "Quantity").value).toBe(1);
    expect(one(nodes, "combobox", "Plan").value).toBe("Standard");

    expect(one(nodes, "textbox", "Message").value).toBe(
      "Sample message text, set through the value prop.",
    );

    one(nodes, "button", "Attachment");
    expect(one(nodes, "textbox", "Disabled").disabled).toBe(true);

    for (const n of nodes) {
      if (["textbox", "spinbutton", "combobox", "slider"].includes(n.role)) {
        expect(n.name, `a ${n.role} without a name`).not.toBe("");
      }
    }
  });

  it("the radio and checkbox groups are named by their legends, with each choice's checked state", async () => {
    const p = await open();
    const nodes = await tree(p, ".demo-choices");

    one(nodes, "group", "Radio");
    one(nodes, "group", "Checkbox");
    expect(one(nodes, "radio", "First option").checked).toBe(true);
    expect(one(nodes, "radio", "Second option").checked).toBe(false);
    expect(one(nodes, "checkbox", "Checked").checked).toBe(true);
    expect(one(nodes, "checkbox", "Not checked").checked).toBe(false);

    expect(one(nodes, "checkbox", "Disabled")).toMatchObject({
      checked: false,
      disabled: true,
    });
  });

  it("the sliders are named, carry their values, and follow the keyboard", async () => {
    const p = await open();

    const volume = one(await tree(p, ".demo-fields"), "slider", "Volume");
    expect(volume.value).toBe(6);

    const level = one(await tree(p, ".demo-fields"), "slider", "Level");

    expect(level).toMatchObject({
      value: 2,
      description:
        "With segments set, the slider shows Meter's ticks, numbered here.",
    });

    await p.focus('.demo-fields input[name="demo-volume"]');
    await p.keyboard.press("ArrowRight");

    expect(one(await tree(p, ".demo-fields"), "slider", "Volume").value).toBe(
      7,
    );
  });
});
