/* Shared test utilities for consumers of @half-built/tooling. Adapted from
   a single-repo test helper: two content-specific
   exports were dropped since neither means anything outside that repo.
   One was a post slug shared by a few of that repo's own suites; the
   other walked a built dist/ tree looking for that repo's own content
   pages. What is left is generic: DOM and canvas test scaffolding any
   consumer's suite can use. The @half-built packages' own suites
   import it too, so what ships is what the packages are tested with. */
import { vi } from "vitest";

/* rAF driven by the fake-timer clock, for suites under vi.useFakeTimers.
   Self-advancing frame stamp: do not lean on performance.now or Date.now
   here, fake timers do not reliably advance them across environments.
   Call after vi.useFakeTimers(); undone by vi.unstubAllGlobals(). */
export function stubRafOnFakeTimers(): void {
  let frameNow = 0;

  vi.stubGlobal(
    "requestAnimationFrame",
    (cb: FrameRequestCallback) =>
      setTimeout(() => {
        frameNow += 16;
        cb(frameNow);
      }, 16) as unknown as number,
  );

  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    clearTimeout(id);
  });
}

/* jsdom's <dialog> support has lagged the platform; polyfill the members
   modal decorators and non-modal popovers use (showModal, show, close)
   so tests exercise your logic, not jsdom's. Touches
   HTMLDialogElement only when called, so node-env tests importing this
   module are unaffected. */
export function polyfillDialog(): void {
  const p = HTMLDialogElement.prototype;

  if (typeof p.showModal !== "function") {
    p.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }

  if (typeof p.show !== "function") {
    p.show = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }

  if (typeof p.close !== "function") {
    p.close = function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }
}

/* A ResizeObserver jsdom lacks, driven by hand. observe() makes the
   callback active and calls it once at once, as a real observer does
   (asynchronously) when it starts watching; disconnect() deactivates it.
   fire() calls every active callback, as a size change would, and
   observing() counts them. Undone by vi.unstubAllGlobals(). */
export function stubResizeObserver(): {
  fire: () => void;
  observing: () => number;
} {
  const active = new Set<() => void>();

  class FakeResizeObserver {
    private readonly run: () => void;

    constructor(cb: ResizeObserverCallback) {
      this.run = () => {
        cb([], this);
      };
    }

    observe(): void {
      active.add(this.run);
      this.run();
    }

    unobserve(): void {
      active.delete(this.run);
    }

    disconnect(): void {
      active.delete(this.run);
    }
  }

  vi.stubGlobal("ResizeObserver", FakeResizeObserver);

  return {
    fire: () => {
      for (const run of [...active]) run();
    },
    observing: () => active.size,
  };
}

/* Canvas call recorder for canvas-painting code under test (it should be
   pure over the 2D context it is handed). Every recorded method pushes
   {op, args} plus the style fields as they stood at call time, so a test
   can ask what color a given rect was painted in. measureText answers 5px
   per character. */
export interface CanvasCall {
  op: string;
  args: unknown[];
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: string;
}
export interface RecordingContext {
  calls: CanvasCall[];
  ops: (op: string) => CanvasCall[];
  ctx: CanvasRenderingContext2D;
}
export function recordingContext(): RecordingContext {
  const calls: CanvasCall[] = [];

  const ctx: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
  };

  const snap = (op: string, args: unknown[]): void => {
    calls.push({
      op,
      args,
      fillStyle: String(ctx.fillStyle),
      strokeStyle: String(ctx.strokeStyle),
      lineWidth: Number(ctx.lineWidth),
      font: String(ctx.font),
      textAlign: String(ctx.textAlign),
    });
  };

  for (const op of [
    "fillRect",
    "strokeRect",
    "beginPath",
    "moveTo",
    "lineTo",
    "stroke",
    "fillText",
    "scale",
    "clearRect",
    "drawImage",
    "save",
    "restore",
  ]) {
    ctx[op] = (...args: unknown[]): void => {
      snap(op, args);
    };
  }

  ctx.measureText = (text: string): { width: number } => {
    snap("measureText", [text]);
    return { width: text.length * 5 };
  };

  return {
    calls,
    ops: (op) => calls.filter((c) => c.op === op),
    ctx: ctx as unknown as CanvasRenderingContext2D,
  };
}
