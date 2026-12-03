// @vitest-environment jsdom
/* DOM tests for the shared plate-modal chrome, in the manner of
   lightbox-dom.test.ts. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { buildPlateModal, measureStage } from "../src/scripts/plate-modal";
import {
  polyfillDialog,
  stubRafOnFakeTimers,
  stubResizeObserver,
} from "../../tooling/src/test-kit/helpers";

describe("buildPlateModal", () => {
  beforeEach(() => {
    polyfillDialog();
    document.body.innerHTML = "<button id='opener'>open</button>";
  });

  it("builds the skeleton: dialog, zone, four corners, plate, close", () => {
    const refs = buildPlateModal(document, { ariaLabel: "Test modal" });
    expect(refs.dialog.classList.contains("pm-dialog")).toBe(true);
    expect(refs.dialog.getAttribute("aria-label")).toBe("Test modal");
    expect(refs.zone.classList.contains("pm-zone")).toBe(true);
    expect(refs.zone.querySelectorAll(".pm-corner").length).toBe(4);
    expect(refs.plate.classList.contains("pm-plate")).toBe(true);
    expect(refs.plate.classList.contains("bracket-frame")).toBe(true);
    expect(refs.closeBtn.classList.contains("pm-close")).toBe(true);
    expect(document.body.contains(refs.dialog)).toBe(true);
  });

  it("legacyPrefix doubles every skeleton class", () => {
    const refs = buildPlateModal(document, {
      ariaLabel: "x",
      legacyPrefix: "lb",
    });

    expect(refs.dialog.classList.contains("pm-dialog")).toBe(true);
    expect(refs.dialog.classList.contains("lb-dialog")).toBe(true);
    expect(refs.zone.classList.contains("lb-zone")).toBe(true);
    expect(refs.zone.querySelector(".lb-corner.lb-c-tl")).not.toBeNull();
    expect(refs.plate.classList.contains("lb-plate")).toBe(true);
    expect(refs.closeBtn.classList.contains("lb-close")).toBe(true);
  });

  it("addLabel positions and extra classes", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    const l = refs.addLabel("bottomRight", "my-readout");
    expect(l.classList.contains("pm-label")).toBe(true);
    expect(l.classList.contains("pm-label-br")).toBe(true);
    expect(l.classList.contains("boxed-label")).toBe(true);
    expect(l.classList.contains("my-readout")).toBe(true);
    expect(refs.plate.contains(l)).toBe(true);
  });

  it("open records the opener and close refocuses it", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    const opener = document.querySelector<HTMLButtonElement>("#opener");
    if (!opener) throw new Error("no opener");
    opener.focus();
    refs.open(opener);
    expect(refs.dialog.hasAttribute("open")).toBe(true);
    refs.close();
    expect(refs.dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  /* The lightbox puts its prev arrow ahead of the plate, so the
     dialog's own first-focusable rule would land there; the modal opens
     on its close box whatever a caller adds around it. */
  it("open focuses the close box, even with a control ahead of it", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    const ahead = document.createElement("button");
    refs.zone.prepend(ahead);
    refs.open(null);
    expect(document.activeElement).toBe(refs.closeBtn);
  });

  it("close button closes; veil click (outside zone) closes", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    refs.open(null);
    refs.closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(refs.dialog.hasAttribute("open")).toBe(false);
    refs.open(null);

    /* A real tap produces a pointerdown before its click; a bare click
       with no press is not something a veil close should react to. */
    refs.dialog.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );

    refs.dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(refs.dialog.hasAttribute("open")).toBe(false);
  });

  it("a press inside the plate released on the veil does not close", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    refs.open(null);

    refs.plate.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );

    refs.dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(refs.dialog.hasAttribute("open")).toBe(true);
  });

  it("a press and click on the veil closes", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    refs.open(null);

    refs.dialog.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );

    refs.dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(refs.dialog.hasAttribute("open")).toBe(false);
  });

  /* Regression (2026-08-23): the veil check must judge by identity, not
     zone.contains. A plate button whose handler swaps its own innerHTML
     detaches the click's target mid-bubble; a detached node is contained
     by nothing, which a containment check misreads as a veil click. */
  it("a click whose target is detached mid-bubble is not a veil click", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    const btn = document.createElement("button");
    const inner = document.createElement("span");
    btn.append(inner);

    btn.addEventListener("click", () => {
      btn.innerHTML = "swapped";
    });

    refs.plate.append(btn);
    refs.open(null);
    inner.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(refs.dialog.hasAttribute("open")).toBe(true);
  });

  it("isOpen tracks the dialog: false before open, true after, false after close", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    expect(refs.isOpen()).toBe(false);
    refs.open(null);
    expect(refs.isOpen()).toBe(true);
    refs.close();
    expect(refs.isOpen()).toBe(false);
  });

  it("open locks the page behind the veil; every close path unlocks it", () => {
    /* A top-layer <dialog> does not stop the document scrolling under
       it; the class carries overflow: hidden. */
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    const root = document.documentElement;
    refs.open(null);
    expect(root.classList.contains("pm-open")).toBe(true);
    refs.close();
    expect(root.classList.contains("pm-open")).toBe(false);
    refs.open(null);
    refs.closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.classList.contains("pm-open")).toBe(false);
    refs.open(null);

    refs.dialog.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    );

    refs.dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.classList.contains("pm-open")).toBe(false);
  });

  /* The available space every consumer sizes against: the dialog less
     the zone's padding (the plate's outer box), less the plate's padding
     and border too (its content box). */
  it("measureStage subtracts the zone's padding, then the plate's padding and border", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });

    Object.defineProperty(refs.dialog, "clientWidth", { value: 1000 });
    Object.defineProperty(refs.dialog, "clientHeight", { value: 800 });
    refs.dialog.style.padding = "0";
    refs.zone.style.padding = "26px 30px";
    refs.plate.style.padding = "25px";
    refs.plate.style.borderStyle = "solid";
    refs.plate.style.borderWidth = "2px 0";

    expect(measureStage(refs.dialog, refs.zone, refs.plate)).toEqual({
      plateW: 940,
      plateH: 748,
      stageW: 890,
      stageH: 694,
    });
  });

  /* The dialog's padding is the gutter kept clear between the zone and
     the window's edges; clientWidth includes it, so it comes off too. */
  it("measureStage subtracts the dialog's gutter before the zone's padding", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });

    Object.defineProperty(refs.dialog, "clientWidth", { value: 1000 });
    Object.defineProperty(refs.dialog, "clientHeight", { value: 800 });
    refs.dialog.style.padding = "18px 29px";
    refs.zone.style.padding = "26px 30px";
    refs.plate.style.padding = "25px";

    expect(measureStage(refs.dialog, refs.zone, refs.plate)).toEqual({
      plateW: 882,
      plateH: 712,
      stageW: 832,
      stageH: 662,
    });
  });

  it("open sets the available space on the dialog, and a resize while open updates it", () => {
    const refs = buildPlateModal(document, { ariaLabel: "x" });
    let width = 600;

    Object.defineProperty(refs.dialog, "clientWidth", { get: () => width });
    Object.defineProperty(refs.dialog, "clientHeight", { value: 400 });
    refs.dialog.style.padding = "0";
    refs.open(null);
    expect(refs.dialog.style.getPropertyValue("--pm-stage-w")).toBe("600px");
    expect(refs.dialog.style.getPropertyValue("--pm-plate-h")).toBe("400px");

    width = 900;
    window.dispatchEvent(new Event("resize"));
    expect(refs.dialog.style.getPropertyValue("--pm-stage-w")).toBe("900px");

    refs.close();
    width = 300;
    window.dispatchEvent(new Event("resize"));
    expect(refs.dialog.style.getPropertyValue("--pm-stage-w")).toBe("900px");
  });

  describe("when the dialog itself changes size", () => {
    /* The observer re-measures on the next frame: frames run on the
       fake clock, and settle() runs one. */
    beforeEach(() => {
      vi.useFakeTimers();
      stubRafOnFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    const settle = () => {
      vi.advanceTimersByTime(16);
    };

    /* A dialog whose content box the test controls: clientWidth reads
       `size.width`, the paddings are zero, so the stage equals it. */
    const sized = () => {
      const refs = buildPlateModal(document, { ariaLabel: "x" });
      const size = { width: 600 };

      Object.defineProperty(refs.dialog, "clientWidth", {
        get: () => size.width,
      });

      Object.defineProperty(refs.dialog, "clientHeight", { value: 400 });
      refs.dialog.style.padding = "0";
      const stageW = () => refs.dialog.style.getPropertyValue("--pm-stage-w");
      return { refs, size, stageW };
    };

    it("a dialog resize while open re-stages and tells subscribers", () => {
      const ro = stubResizeObserver();
      const { refs, size, stageW } = sized();
      const seen: string[] = [];

      refs.onStage(() => {
        seen.push(stageW());
      });

      refs.open(null);
      settle();
      seen.length = 0;
      size.width = 585;
      ro.fire();
      settle();
      expect(seen).toEqual(["585px"]);
    });

    it("the re-measure waits for the next frame, and a close cancels it", () => {
      const ro = stubResizeObserver();
      const { refs, size, stageW } = sized();
      refs.open(null);
      settle();

      size.width = 585;
      ro.fire();
      expect(stageW()).toBe("600px");
      settle();
      expect(stageW()).toBe("585px");

      size.width = 570;
      ro.fire();
      refs.close();
      settle();
      expect(stageW()).toBe("585px");
    });

    it("after close nothing re-stages; a reopen observes again", () => {
      const ro = stubResizeObserver();
      const { refs, size, stageW } = sized();
      refs.open(null);
      settle();
      refs.close();
      expect(ro.observing()).toBe(0);

      size.width = 300;
      ro.fire();
      settle();
      window.dispatchEvent(new Event("resize"));
      expect(stageW()).toBe("600px");

      refs.open(null);
      settle();
      expect(ro.observing()).toBe(1);
      size.width = 500;
      ro.fire();
      settle();
      expect(stageW()).toBe("500px");
    });

    it("unsubscribe stops one subscriber, even mid-notify, and the rest still run", () => {
      const ro = stubResizeObserver();
      const { refs } = sized();
      const calls = { a: 0, b: 0 };

      const offA = refs.onStage(() => {
        calls.a += 1;
        offA();
      });

      refs.onStage(() => {
        calls.b += 1;
      });

      /* The observer's first call, at open, is the round in which a
         unsubscribes; b still runs in it, then in both later rounds. */
      refs.open(null);
      settle();
      ro.fire();
      settle();
      ro.fire();
      settle();
      expect(calls).toEqual({ a: 1, b: 3 });
    });

    it("the dialog's own scrollbar leaving doesn't widen the stage; a window resize does", () => {
      const ro = stubResizeObserver();
      const { refs, size, stageW } = sized();
      let bar = 0;

      Object.defineProperty(refs.dialog, "offsetWidth", {
        get: () => size.width + bar,
      });

      let calls = 0;

      refs.onStage(() => {
        calls += 1;
      });

      refs.open(null);
      settle();

      // The scrollbar arrives: the content box narrows by its width.
      bar = 15;
      size.width = 585;
      ro.fire();
      settle();
      expect(stageW()).toBe("585px");
      calls = 0;

      /* It goes: widening back would let content that shrinks when it
         narrows bring it back, and flip the dialog every frame. */
      bar = 0;
      size.width = 600;
      ro.fire();
      settle();
      expect({ stage: stageW(), calls }).toEqual({ stage: "585px", calls: 0 });

      window.dispatchEvent(new Event("resize"));
      expect({ stage: stageW(), calls }).toEqual({ stage: "600px", calls: 1 });
    });

    it("without ResizeObserver a window resize still re-stages and tells subscribers", () => {
      vi.stubGlobal("ResizeObserver", undefined);
      const { refs, size, stageW } = sized();
      let calls = 0;

      refs.onStage(() => {
        calls += 1;
      });

      refs.open(null);
      settle();
      size.width = 700;
      window.dispatchEvent(new Event("resize"));
      expect({ calls, stage: stageW() }).toEqual({ calls: 1, stage: "700px" });
    });
  });
});
