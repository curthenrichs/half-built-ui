// @vitest-environment jsdom
/* DOM runtime tests for the lightbox decorator, in the manner of
   code-island-dom.test.ts. Fixture markup mirrors the built output of
   the content components (BlogImage, Gallery, Walkthrough/Step). */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  mountLightbox,
  swapToFull,
  prefersLeanData,
  FALLBACK_BOX,
} from "../src/scripts/lightbox";
import { LOADING_GRACE_MS } from "../src/scripts/image-loading";
import {
  polyfillDialog,
  stubRafOnFakeTimers,
  stubResizeObserver,
} from "../../tooling/src/test-kit/helpers";

const PAGE = `
  <main class="prose">
    <figure class="blog-image">
      <a class="lightbox-link" href="/full/solo.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="A solo figure">
        <img src="/thumb/solo.jpg" alt="A solo figure">
      </a>
    </figure>
    <figure class="blog-image tall-image">
      <a class="lightbox-link" href="/full/tall.jpg" data-lb-w="1000" data-lb-h="4000" data-lb-caption="A tall schematic">
        <img src="/thumb/tall.jpg" alt="A tall schematic">
      </a>
    </figure>
    <div class="gallery-plates bracket-frame">
      <figure class="gallery-plate"><div class="gallery-frame">
        <a class="lightbox-link" href="/full/g1.jpg" data-lb-w="2000" data-lb-h="1500" data-lb-caption="Plate one"><img src="/thumb/g1.jpg" alt="Plate one"></a>
      </div></figure>
      <figure class="gallery-plate"><div class="gallery-frame">
        <a class="lightbox-link" href="/full/g2.jpg" data-lb-w="2000" data-lb-h="1500" data-lb-caption="Plate two"><img src="/thumb/g2.jpg" alt="Plate two"></a>
      </div></figure>
      <figure class="gallery-plate"><div class="gallery-frame">
        <a class="lightbox-link" href="/full/g3.jpg" data-lb-w="1500" data-lb-h="2000" data-lb-caption="Plate three"><img src="/thumb/g3.jpg" alt="Plate three"></a>
      </div></figure>
    </div>
    <ol class="walkthrough">
      <li class="step"><div class="step-media">
        <a class="lightbox-link" href="/full/w1.jpg" data-lb-w="1928" data-lb-h="2560" data-lb-caption="Step one"><img src="/thumb/w1.jpg" alt="Step one"></a>
      </div><div class="step-body"><p>One</p></div></li>
      <li class="step"><div class="step-media">
        <a class="lightbox-link" href="/full/w2a.jpg" data-lb-w="1440" data-lb-h="2560" data-lb-caption="Step two, front"><img src="/thumb/w2a.jpg" alt="Step two, front"></a>
        <a class="lightbox-link" href="/full/w2b.jpg" data-lb-w="1440" data-lb-h="2560" data-lb-caption="Step two, back"><img src="/thumb/w2b.jpg" alt="Step two, back"></a>
      </div><div class="step-body"><p>Two</p></div></li>
    </ol>
    <ol class="walkthrough">
      <li class="step"><div class="step-media">
        <a class="lightbox-link" href="/full/w3.jpg" data-lb-w="2560" data-lb-h="1440" data-lb-caption="Other walkthrough"><img src="/thumb/w3.jpg" alt="Other walkthrough"></a>
      </div><div class="step-body"><p>Three</p></div></li>
    </ol>
  </main>`;

function openViaClick(selector: string): void {
  const link = document.querySelector<HTMLAnchorElement>(selector);
  if (!link) throw new Error(`no link for ${selector}`);

  link.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
}

const dialog = (): HTMLDialogElement => {
  const d = document.querySelector<HTMLDialogElement>("dialog.lb-dialog");
  if (!d) throw new Error("dialog not built");
  return d;
};

beforeEach(() => {
  polyfillDialog();
  document.body.innerHTML = PAGE;
  mountLightbox(document);
});

describe("open and close", () => {
  it("builds no dialog until first use", () => {
    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
  });

  it("click opens the modal and prevents navigation", () => {
    openViaClick(".blog-image a.lightbox-link");
    expect(dialog().hasAttribute("open")).toBe(true);
  });

  it("close button closes and focus returns to the opening link", () => {
    openViaClick(".blog-image a.lightbox-link");
    dialog().querySelector<HTMLButtonElement>(".lb-close")?.click();
    expect(dialog().hasAttribute("open")).toBe(false);

    expect(document.activeElement).toBe(
      document.querySelector(".blog-image a.lightbox-link"),
    );
  });

  it("veil click closes; clicks inside the zone do not", () => {
    openViaClick(".blog-image a.lightbox-link");

    dialog()
      .querySelector(".lb-plate")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(dialog().hasAttribute("open")).toBe(true);
    /* A real tap produces a pointerdown before its click. */
    dialog().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    dialog().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(dialog().hasAttribute("open")).toBe(false);
  });

  it("reuses one dialog across opens", () => {
    openViaClick(".blog-image a.lightbox-link");
    dialog().close();
    openViaClick(".gallery-plates a.lightbox-link");
    expect(document.querySelectorAll("dialog.lb-dialog").length).toBe(1);
  });
});

describe("solo mode", () => {
  it("shows caption, dims, and readout; hides counter, arrows, thumbs", () => {
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    expect(d.querySelector(".lb-caption")?.textContent).toBe("A solo figure");
    expect(d.querySelector(".lb-dims")?.textContent).toBe("1600 × 1200");
    expect(d.querySelector(".lb-readout")?.textContent).toBe("FIT · 0,0");
    expect(d.querySelector<HTMLElement>(".lb-counter")?.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>(".lb-prev")?.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>(".lb-next")?.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>(".lb-thumbs")?.hidden).toBe(true);
  });

  it("sizes the image from the fallback box when rects measure zero", () => {
    openViaClick(".blog-image a.lightbox-link");
    // 1600x1200 in the 800x600 fallback box: fit 0.5, so width 800px
    const img = dialog().querySelector<HTMLImageElement>(".lb-img");

    expect(img?.style.width).toBe(
      `${String(1600 * (FALLBACK_BOX.w / 1600))}px`,
    );
  });
});

describe("full-resolution swap", () => {
  it("shows the in-page rendition immediately, swaps when the original loads", () => {
    const target = document.createElement("img");
    target.src = "/thumb/solo.jpg";
    const probe = swapToFull(target, "/full/solo.jpg", document);
    expect(probe).not.toBeNull();
    expect(target.src).toContain("/thumb/solo.jpg");
    probe?.dispatchEvent(new Event("load"));
    expect(target.src).toContain("/full/solo.jpg");
  });

  it("an item already showing its full source clears an earlier pending load", () => {
    const target = document.createElement("img");
    target.setAttribute("src", "/full/self.svg");
    target.dataset.pending = "/full/previous.jpg";
    expect(swapToFull(target, "/full/self.svg", document)).toBeNull();
    expect(target.dataset.pending).toBeUndefined();
  });

  it("ignores a stale load after navigating away", () => {
    const target = document.createElement("img");
    target.src = "/thumb/g1.jpg";
    const probe = swapToFull(target, "/full/g1.jpg", document);
    target.dataset.pending = "/full/g2.jpg";
    probe?.dispatchEvent(new Event("load"));
    expect(target.src).toContain("/thumb/g1.jpg");
  });
});

/* The original's URL rides in data-lb-original, out of the href that
   crawlers follow; the href is the in-page rendition. The lightbox
   swaps to the original unless the browser reports data saver or a
   slow connection (navigator.connection, Chromium only). */
describe("original source and lean connections", () => {
  const ORIGINAL = `<a class="lightbox-link" id="orig" href="/r/photo.webp" data-lb-original="/o/photo.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="Photo"><img src="/r/photo-640.webp" alt="Photo"></a>`;

  const setConnection = (value: unknown): void => {
    Object.defineProperty(navigator, "connection", {
      value,
      configurable: true,
    });
  };

  const pending = (): string | undefined =>
    dialog().querySelector<HTMLImageElement>(".lb-img")?.dataset.pending;

  beforeEach(() => {
    document.body.innerHTML = ORIGINAL;
    mountLightbox(document);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "connection");
  });

  it("swaps to data-lb-original, not the href", () => {
    openViaClick("#orig");
    expect(pending()).toBe("/o/photo.jpg");
  });

  it("without data-lb-original it swaps to the href, as before", () => {
    document.body.innerHTML = ORIGINAL.replace(
      ' data-lb-original="/o/photo.jpg"',
      "",
    );

    mountLightbox(document);
    openViaClick("#orig");
    expect(pending()).toBe("/r/photo.webp");
  });

  it.each([
    [{ saveData: true, effectiveType: "4g" }],
    [{ saveData: false, effectiveType: "slow-2g" }],
    [{ saveData: false, effectiveType: "2g" }],
    [{ saveData: false, effectiveType: "3g" }],
  ])(
    "loads the link's webp, not the original, on a lean connection %j",
    (connection) => {
      setConnection(connection);
      openViaClick("#orig");
      expect(pending()).toBe("/r/photo.webp");

      expect(dialog().querySelector(".lb-img")?.getAttribute("src")).toBe(
        "/r/photo-640.webp",
      );
    },
  );

  /* swapToFull lands a load only while dataset.pending still names
     it, so a lean step must replace the last item's marker or that
     original arrives over the new item. */
  it("a load still in flight from the last item never lands after a lean step", () => {
    document.body.innerHTML = `<div class="gallery-plates">${ORIGINAL}${ORIGINAL.replace(/photo/g, "other").replace('id="orig"', 'id="orig2"')}</div>`;
    mountLightbox(document);
    openViaClick("#orig");
    expect(pending()).toBe("/o/photo.jpg");

    setConnection({ saveData: true });
    dialog().querySelector<HTMLButtonElement>(".lb-next")?.click();

    expect(pending()).toBe("/r/other.webp");

    expect(dialog().querySelector(".lb-img")?.getAttribute("src")).toBe(
      "/r/other-640.webp",
    );
  });

  it("a fast connection without data saver still swaps", () => {
    setConnection({ saveData: false, effectiveType: "4g" });
    openViaClick("#orig");
    expect(pending()).toBe("/o/photo.jpg");
  });

  it("prefersLeanData reads the connection, and no connection means no", () => {
    expect(prefersLeanData(navigator)).toBe(false);
    setConnection({ saveData: true });
    expect(prefersLeanData(navigator)).toBe(true);
    setConnection({ effectiveType: "3g" });
    expect(prefersLeanData(navigator)).toBe(true);
    setConnection({ effectiveType: "4g", saveData: false });
    expect(prefersLeanData(navigator)).toBe(false);
  });
});

describe("gallery sets", () => {
  beforeEach(() => {
    openViaClick(".gallery-plates a.lightbox-link");
  });

  it("shows counter, arrows, and one thumb per plate", () => {
    const d = dialog();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");
    expect(d.querySelector<HTMLElement>(".lb-prev")?.hidden).toBe(false);
    expect(d.querySelectorAll(".lb-thumb").length).toBe(3);

    expect(
      d.querySelectorAll(".lb-thumb")[0].classList.contains("active"),
    ).toBe(true);
  });

  /* The counter is a live region, so it is written through announce()
     (core/dom.ts): reopening at the same plate still changes it, and it
     is never emptied on the way. */
  it("reopening at the same plate still changes the counter", () => {
    const d = dialog();
    d.close();
    openViaClick(".gallery-plates a.lightbox-link");
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03 ");
  });

  it("next advances with wrap-around and updates caption + active thumb", () => {
    const d = dialog();
    const next = d.querySelector<HTMLButtonElement>(".lb-next");
    next?.click();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("02 / 03");
    expect(d.querySelector(".lb-caption")?.textContent).toBe("Plate two");
    next?.click();
    next?.click();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");

    expect(
      d.querySelectorAll(".lb-thumb")[0].classList.contains("active"),
    ).toBe(true);
  });

  it("arrow keys navigate", () => {
    const d = dialog();

    d.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );

    expect(d.querySelector(".lb-counter")?.textContent).toBe("02 / 03");

    d.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );

    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");
  });

  it("clicking a thumb jumps to that image", () => {
    const d = dialog();
    d.querySelectorAll<HTMLButtonElement>(".lb-thumb")[2].click();
    expect(d.querySelector(".lb-caption")?.textContent).toBe("Plate three");
  });

  it("solo images ignore arrow keys", () => {
    dialog().close();
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();

    d.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );

    expect(d.querySelector(".lb-caption")?.textContent).toBe("A solo figure");
  });

  it("a two-finger pinch does not trigger swipe navigation on release", () => {
    const d = dialog();
    const viewbox = d.querySelector(".lb-viewbox");

    /* jsdom lacks a PointerEvent constructor;
       dispatch MouseEvents typed as pointer events and attach pointerId,
       the only pointer-specific field the listeners read. */
    const pointer = (
      type: string,
      pointerId: number,
      x: number,
      y: number,
    ): Event => {
      const ev = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      });

      Object.defineProperty(ev, "pointerId", { value: pointerId });
      return ev;
    };

    viewbox?.dispatchEvent(pointer("pointerdown", 1, 300, 300));
    viewbox?.dispatchEvent(pointer("pointerdown", 2, 700, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 1, 380, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 2, 600, 300));
    viewbox?.dispatchEvent(pointer("pointerup", 1, 380, 300));
    viewbox?.dispatchEvent(pointer("pointerup", 2, 600, 300));
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");
    expect(d.querySelector(".lb-caption")?.textContent).toBe("Plate one");
  });
});

describe("walkthrough sets", () => {
  it("every photo in one walkthrough forms a set, across steps and multi-photo cells", () => {
    openViaClick(".walkthrough a.lightbox-link");
    const d = dialog();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");
    expect(d.querySelectorAll(".lb-thumb").length).toBe(3);
    d.querySelector<HTMLButtonElement>(".lb-next")?.click();
    d.querySelector<HTMLButtonElement>(".lb-next")?.click();
    expect(d.querySelector(".lb-caption")?.textContent).toBe("Step two, back");
  });

  it("a second walkthrough is its own set, not chained to the first", () => {
    openViaClick('a.lightbox-link[href="/full/w3.jpg"]');
    const d = dialog();
    expect(d.querySelector<HTMLElement>(".lb-prev")?.hidden).toBe(true);
    expect(d.querySelector<HTMLElement>(".lb-next")?.hidden).toBe(true);
  });

  it("gallery and walkthrough sets do not see each other", () => {
    openViaClick(".gallery-plates a.lightbox-link");
    expect(dialog().querySelectorAll(".lb-thumb").length).toBe(3);
  });
});

describe("zoom and pan interactions", () => {
  beforeEach(() => {
    openViaClick(".blog-image a.lightbox-link");
  });

  it("plus and minus keys zoom around center; 0 returns to fit", () => {
    const d = dialog();
    const out = (): string => d.querySelector(".lb-readout")?.textContent ?? "";
    expect(out()).toBe("FIT · 0,0");
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    // 1600x1200 in the 800x600 fallback box: fit 0.5; one step is x1.2
    expect(out()).toBe("60% · +0,+0");
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
    expect(out()).toBe("FIT · 0,0");
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true }));
    // below fit: clamped pan keeps it centered on the mat
    expect(out()).toBe("42% · +0,+0");
  });

  it("double-click toggles between fit and 100%", () => {
    const d = dialog();
    const img = d.querySelector<HTMLImageElement>(".lb-img");

    img?.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 0, clientY: 0 }),
    );

    expect(d.querySelector(".lb-readout")?.textContent).toContain("100%");

    img?.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 0, clientY: 0 }),
    );

    expect(d.querySelector(".lb-readout")?.textContent).toBe("FIT · 0,0");
  });

  it("double-click from any non-initial state returns to fit, centered", () => {
    const d = dialog();
    const out = (): string => d.querySelector(".lb-readout")?.textContent ?? "";
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    expect(out()).toBe("60% · +0,+0");
    const img = d.querySelector<HTMLImageElement>(".lb-img");

    img?.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 0, clientY: 0 }),
    );

    expect(out()).toBe("FIT · 0,0");
  });

  it("suppresses native image dragging so drag pans instead", () => {
    const d = dialog();
    const img = d.querySelector<HTMLImageElement>(".lb-img");
    expect(img?.draggable).toBe(false);
    const drag = new Event("dragstart", { bubbles: true, cancelable: true });
    img?.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
  });

  it("wheel zooms in and updates the image size", () => {
    const d = dialog();
    const img = d.querySelector<HTMLImageElement>(".lb-img");
    const before = img?.style.width;

    d.querySelector(".lb-viewbox")?.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -100,
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(img?.style.width).not.toBe(before);
    expect(d.querySelector(".lb-readout")?.textContent).toContain("%");
  });
});

describe("pan on tall images", () => {
  const pointer = (
    type: string,
    pointerId: number,
    x: number,
    y: number,
  ): Event => {
    const ev = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    });

    Object.defineProperty(ev, "pointerId", { value: pointerId });
    return ev;
  };

  it("pans vertically at the initial fit-width view, without zooming first", () => {
    openViaClick(".tall-image a.lightbox-link");
    const d = dialog();
    const out = (): string => d.querySelector(".lb-readout")?.textContent ?? "";
    // 1000x4000 in the 800x600 fallback box: fit-width zoom 0.8,
    // y = (4000*0.8 - 600) / 2 = 1300, so it opens scrolled to the top.
    expect(out()).toBe("FIT · +0,+1300");
    const viewbox = d.querySelector(".lb-viewbox");
    viewbox?.dispatchEvent(pointer("pointerdown", 1, 300, 500));
    // Drag upward (negative clientY delta): reveals more of the bottom,
    // so y should decrease from the top-scrolled 1300.
    viewbox?.dispatchEvent(pointer("pointermove", 1, 300, 400));
    expect(out()).toBe("FIT · +0,+1200");
  });
});

describe("free pan world", () => {
  const pointer = (
    type: string,
    pointerId: number,
    x: number,
    y: number,
  ): Event => {
    const ev = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    });

    Object.defineProperty(ev, "pointerId", { value: pointerId });
    return ev;
  };

  it("pans at fit and keeps going past the old edge-stop bounds", () => {
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    const out = (): string => d.querySelector(".lb-readout")?.textContent ?? "";
    expect(out()).toBe("FIT · 0,0");
    const viewbox = d.querySelector(".lb-viewbox");
    viewbox?.dispatchEvent(pointer("pointerdown", 1, 400, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 1, 600, 300));
    expect(out()).toBe("FIT · +200,+0");
    // 1600x1200 at fit 0.5 exactly fills the 800x600 fallback box; the
    // old clamp pinned x to 0. Free drag sails past it.
    viewbox?.dispatchEvent(pointer("pointermove", 1, 1300, 260));
    expect(out()).toBe("FIT · +900,-40");
  });

  it("HOME button appears when the view is out of whack and resets it", () => {
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    const home = d.querySelector<HTMLButtonElement>(".lb-home");
    expect(home?.hidden).toBe(true);
    const viewbox = d.querySelector(".lb-viewbox");
    viewbox?.dispatchEvent(pointer("pointerdown", 1, 400, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 1, 1100, 300));
    expect(d.querySelector(".lb-readout")?.textContent).toBe("FIT · +700,+0");
    expect(home?.hidden).toBe(false);
    home?.click();
    expect(d.querySelector(".lb-readout")?.textContent).toBe("FIT · 0,0");
    expect(home?.hidden).toBe(true);
  });

  it("a press starting on HOME never drags the world", () => {
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    const out = (): string => d.querySelector(".lb-readout")?.textContent ?? "";
    const viewbox = d.querySelector(".lb-viewbox");
    viewbox?.dispatchEvent(pointer("pointerdown", 1, 400, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 1, 1100, 300));
    viewbox?.dispatchEvent(pointer("pointerup", 1, 1100, 300));
    expect(out()).toBe("FIT · +700,+0");
    const home = d.querySelector<HTMLButtonElement>(".lb-home");
    expect(home?.hidden).toBe(false);
    home?.dispatchEvent(pointer("pointerdown", 2, 420, 560));
    viewbox?.dispatchEvent(pointer("pointermove", 2, 460, 560));
    expect(out()).toBe("FIT · +700,+0");
  });

  it("horizontal swipe no longer navigates the set; thumbs do", () => {
    openViaClick(".gallery-plates a.lightbox-link");
    const d = dialog();
    const viewbox = d.querySelector(".lb-viewbox");
    viewbox?.dispatchEvent(pointer("pointerdown", 1, 500, 300));
    viewbox?.dispatchEvent(pointer("pointermove", 1, 380, 305));
    viewbox?.dispatchEvent(pointer("pointerup", 1, 380, 305));
    expect(d.querySelector(".lb-counter")?.textContent).toBe("01 / 03");
    d.querySelectorAll<HTMLButtonElement>(".lb-thumb")[1].click();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("02 / 03");
  });
});

describe("modified clicks fall through to the browser", () => {
  it("does not open the lightbox on a ctrl-click", () => {
    const link = document.querySelector<HTMLAnchorElement>(
      ".blog-image a.lightbox-link",
    );

    link?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );

    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
  });

  it("does not open the lightbox on a non-primary-button click", () => {
    const link = document.querySelector<HTMLAnchorElement>(
      ".blog-image a.lightbox-link",
    );

    link?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 1 }),
    );

    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
  });

  it("still opens on a plain primary click", () => {
    openViaClick(".blog-image a.lightbox-link");
    expect(dialog().hasAttribute("open")).toBe(true);
  });
});

describe("island lifecycle", () => {
  it("mounting twice on the same fixture still builds one dialog", () => {
    document.body.innerHTML = PAGE;
    mountLightbox(document);
    mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    expect(document.querySelectorAll("dialog.lb-dialog").length).toBe(1);
  });

  it("destroy removes the dialog; a click on a link after destroy does not reopen it", () => {
    document.body.innerHTML = PAGE;
    const handle = mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    expect(document.querySelector("dialog.lb-dialog")).not.toBeNull();
    handle.destroy();
    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
    openViaClick(".blog-image a.lightbox-link");
    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
  });

  it("a custom viewer label lands on the dialog's aria-label", () => {
    document.body.innerHTML = PAGE;
    mountLightbox(document, { labels: { viewer: "Custom viewer" } });
    openViaClick(".blog-image a.lightbox-link");
    expect(dialog().getAttribute("aria-label")).toBe("Custom viewer");
  });

  it("destroy while open clears the scroll lock", () => {
    document.body.innerHTML = PAGE;
    const handle = mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    expect(document.documentElement.classList.contains("pm-open")).toBe(true);
    handle.destroy();
    expect(document.documentElement.classList.contains("pm-open")).toBe(false);
  });

  it("a resize while open re-measures the box", () => {
    document.body.innerHTML = PAGE;
    mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    const viewbox = d.querySelector<HTMLElement>(".lb-viewbox");
    if (!viewbox) throw new Error("no viewbox");

    // 1600x1200 in the fallback 800x600 box: fit 0.5, width 800px.
    const img = d.querySelector<HTMLImageElement>(".lb-img");
    expect(img?.style.width).toBe("800px");

    sizeBox(viewbox, 400, 300);
    window.dispatchEvent(new Event("resize"));
    // 1600x1200 in the new 400x300 box: fit 0.25, width 400px.
    expect(img?.style.width).toBe("400px");

    /* The resize left the view at fit for the new box; the readout's
       stored fit anchor must have moved with it, or this reads as a
       live percentage instead of FIT. */
    expect(d.querySelector(".lb-readout")?.textContent).toBe("FIT · 0,0");
  });

  it("a stage change with no window resize re-measures the box", () => {
    vi.useFakeTimers();
    stubRafOnFakeTimers();
    const ro = stubResizeObserver();
    document.body.innerHTML = PAGE;
    mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    const d = dialog();
    const viewbox = d.querySelector<HTMLElement>(".lb-viewbox");
    const img = d.querySelector<HTMLImageElement>(".lb-img");
    if (!viewbox) throw new Error("no viewbox");
    expect(img?.style.width).toBe("800px");

    // The dialog's own scrollbar narrowed the stage: only the observer fires.
    sizeBox(viewbox, 400, 300);
    ro.fire();
    vi.advanceTimersByTime(16); // the plate modal re-measures on the next frame
    expect(img?.style.width).toBe("400px");
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("the box is the viewbox's client box, not its border box", () => {
    document.body.innerHTML = PAGE;
    mountLightbox(document);
    openViaClick(".blog-image a.lightbox-link");
    const viewbox = dialog().querySelector<HTMLElement>(".lb-viewbox");
    if (!viewbox) throw new Error("no viewbox");
    dialog().close();

    /* Built at the first open: give the box a 2px border, then reopen.
       1600x1200 fits the 400x300 inside the border at 0.25, so 400px
       wide, not 404px (fit to the 404x304 border box is 0.2525). */
    viewbox.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 404,
        bottom: 304,
        width: 404,
        height: 304,
      }) as DOMRect;

    sizeBox(viewbox, 400, 300);
    openViaClick(".blog-image a.lightbox-link");

    expect(
      document.querySelector<HTMLImageElement>(".lb-img")?.style.width,
    ).toBe("400px");
  });
});

/* The viewbox's client box (inside its border), which jsdom leaves 0. */
function sizeBox(el: HTMLElement, w: number, h: number): void {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: w });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: h });
}

describe("custom selector grouping", () => {
  const CUSTOM = `
    <main>
      <div class="gallery-plates">
        <a class="shot" href="/full/c1.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="One"><img src="/thumb/c1.jpg" alt="One"></a>
        <a class="shot" href="/full/c2.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="Two"><img src="/thumb/c2.jpg" alt="Two"></a>
      </div>
      <div class="strip">
        <a class="shot" href="/full/s1.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="S one"><img src="/thumb/s1.jpg" alt="S one"></a>
        <a class="shot" href="/full/s2.jpg" data-lb-w="1600" data-lb-h="1200" data-lb-caption="S two"><img src="/thumb/s2.jpg" alt="S two"></a>
      </div>
    </main>`;

  beforeEach(() => {
    document.body.innerHTML = CUSTOM;
    mountLightbox(document, { selector: "a.shot" });
  });

  it("an overridden selector still forms sets inside the default group containers", () => {
    openViaClick(".gallery-plates a.shot");

    expect(dialog().querySelector<HTMLElement>(".lb-counter")?.hidden).toBe(
      false,
    );
  });

  it("groupSelector extends grouping to a container the defaults do not know", () => {
    document.body.innerHTML = CUSTOM;

    mountLightbox(document, {
      selector: "a.shot",
      groupSelector: ".gallery-plates, .strip",
    });

    openViaClick(".strip a.shot");

    expect(dialog().querySelector<HTMLElement>(".lb-counter")?.hidden).toBe(
      false,
    );
  });
});

/* The viewbox reuses the image loading state (watchImage) whenever its
   image has nothing to show yet. jsdom never fetches, so complete is
   pinned on the prototype for each test and restored after. */
describe("loading state", () => {
  const proto = HTMLImageElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "complete");

  const pinComplete = (value: boolean): void => {
    Object.defineProperty(proto, "complete", {
      configurable: true,
      get: () => value,
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (original) Object.defineProperty(proto, "complete", original);
  });

  /* The mark lands only once the grace period passes with the image
     still downloading. */
  const graceOver = (): void => {
    vi.advanceTimersByTime(LOADING_GRACE_MS);
  };

  const viewbox = (): HTMLElement => {
    const v = dialog().querySelector<HTMLElement>(".lb-viewbox");
    if (!v) throw new Error("no viewbox");
    return v;
  };

  const lbImg = (): HTMLImageElement => {
    const i = dialog().querySelector<HTMLImageElement>(".lb-img");
    if (!i) throw new Error("no lb-img");
    return i;
  };

  it("an image with nothing to show yet marks the viewbox loading with one label", () => {
    pinComplete(false);
    openViaClick(".blog-image a.lightbox-link");
    graceOver();
    expect(viewbox().hasAttribute("data-loading")).toBe(true);
    expect(viewbox().querySelectorAll(".img-loading").length).toBe(1);
  });

  it("the viewbox clears on load", () => {
    pinComplete(false);
    openViaClick(".blog-image a.lightbox-link");
    graceOver();
    lbImg().dispatchEvent(new Event("load"));
    expect(viewbox().hasAttribute("data-loading")).toBe(false);
  });

  it("the viewbox clears on error", () => {
    pinComplete(false);
    openViaClick(".blog-image a.lightbox-link");
    graceOver();
    lbImg().dispatchEvent(new Event("error"));
    expect(viewbox().hasAttribute("data-loading")).toBe(false);
  });

  it("next, next before anything loads leaves one label and stays loading", () => {
    pinComplete(false);
    openViaClick(".gallery-plates a.lightbox-link");
    const next = dialog().querySelector<HTMLButtonElement>(".lb-next");
    next?.click();
    next?.click();
    graceOver();
    expect(viewbox().hasAttribute("data-loading")).toBe(true);
    expect(viewbox().querySelectorAll(".img-loading").length).toBe(1);
  });

  it("a complete in-page rendition opens with no loading state", () => {
    pinComplete(true);
    openViaClick(".blog-image a.lightbox-link");
    graceOver();
    expect(viewbox().hasAttribute("data-loading")).toBe(false);
    expect(viewbox().querySelectorAll(".img-loading").length).toBe(0);
  });
});

describe("navigation and pointer edges", () => {
  const press = (type: string, pointerId: number): Event =>
    Object.assign(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: 400,
        clientY: 300,
      }),
      { pointerId },
    );

  it("the prev arrow steps back, wrapping to the last plate", () => {
    openViaClick(".gallery-plates a.lightbox-link");
    const d = dialog();
    d.querySelector<HTMLButtonElement>(".lb-prev")?.click();
    expect(d.querySelector(".lb-counter")?.textContent).toBe("03 / 03");
    expect(d.querySelector(".lb-caption")?.textContent).toBe("Plate three");
  });

  it("navigating scrolls the active thumb into view", () => {
    const scrolled: Element[] = [];

    /* jsdom has no scrollIntoView; the island guards for that, so the
       test supplies one to see the call. */
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement) {
        scrolled.push(this);
      },
    });

    try {
      openViaClick(".gallery-plates a.lightbox-link");
      const d = dialog();
      d.querySelector<HTMLButtonElement>(".lb-next")?.click();
      expect(scrolled.at(-1)).toBe(d.querySelectorAll(".lb-thumb")[1]);
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });

  it("a drag press captures its pointer on the viewbox", () => {
    openViaClick(".blog-image a.lightbox-link");
    const viewbox = dialog().querySelector<HTMLElement>(".lb-viewbox");
    if (!viewbox) throw new Error("no viewbox");
    const captured: number[] = [];

    viewbox.setPointerCapture = (id: number) => {
      captured.push(id);
    };

    viewbox.dispatchEvent(press("pointerdown", 7));
    expect(captured).toEqual([7]);
  });

  it("a link with no image opens on its href as the in-page rendition", () => {
    document.body.innerHTML = `<a class="lightbox-link" id="bare" href="/full/bare.jpg" data-lb-w="800" data-lb-h="600" data-lb-caption="Bare">Bare</a>`;
    mountLightbox(document);
    openViaClick("#bare");

    expect(dialog().querySelector(".lb-img")?.getAttribute("src")).toBe(
      "/full/bare.jpg",
    );
  });

  it("a page with no lightbox links mounts nothing, and its destroy is safe", () => {
    document.body.innerHTML = "<main><p>No images here.</p></main>";
    const handle = mountLightbox(document);

    expect(() => {
      handle.destroy();
    }).not.toThrow();

    expect(document.querySelector("dialog.lb-dialog")).toBeNull();
  });
});
