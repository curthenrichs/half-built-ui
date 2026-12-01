import { claim, release, type Island, type IslandHandle } from "./core/island";

/* The house slider's fill (.field-range in @half-built/css). Firefox
   paints the filled part of a range track natively; Chromium and Safari
   have no such pseudo-element, so the track draws the fill from
   --range-fill, which this keeps at the value's share of min..max. Without
   it the slider still works and the track shows no fill. */

const ISLAND = "range-fill";

export interface RangeFillOptions {
  selector?: string;
}

function share(input: HTMLInputElement): string {
  const min = Number(input.min || "0");
  const max = Number(input.max || "100");
  const value = Number(input.value);
  const span = max - min;

  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(value)) {
    return "0%";
  }

  const pct = Math.min(Math.max(((value - min) / span) * 100, 0), 100);

  return `${String(Math.round(pct * 100) / 100)}%`;
}

export const mountRangeFill: Island<RangeFillOptions> = (
  root,
  options = {},
): IslandHandle => {
  const { selector = "input.field-range" } = options;
  const owned: (() => void)[] = [];

  for (const input of root.querySelectorAll<HTMLInputElement>(selector)) {
    if (!claim(input, ISLAND)) continue;

    const paint = (): void => {
      input.style.setProperty("--range-fill", share(input));
    };

    /* A form reset moves the knob without an input event, and only
       after the reset event, so repaint on the next task. */
    const onReset = (): void => {
      setTimeout(paint, 0);
    };

    const form = input.form;

    paint();
    input.addEventListener("input", paint);
    form?.addEventListener("reset", onReset);

    owned.push(() => {
      input.removeEventListener("input", paint);
      form?.removeEventListener("reset", onReset);
      release(input, ISLAND);
    });
  }

  return {
    destroy(): void {
      for (const undo of owned) undo();
    },
  };
};
