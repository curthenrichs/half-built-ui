/* The scale under a Meter or a slider. Each mark sits at a fraction of
   the bar (0 to 1) and carries its text; the end marks say which edge
   they hug, so the first and last labels stay inside the bar instead
   of centering over its ends. minLabel and maxLabel work with or
   without segments; tickLabels numbers every segment boundary and needs
   segments and a real range. */

export interface ScaleMark {
  at: number;
  text: string;
  edge?: "start" | "end";
}

export interface ScaleOptions {
  min: number;
  max: number;
  segments?: number;
  tickLabels?: boolean;
  minLabel?: string;
  maxLabel?: string;
}

const round2 = (n: number): string => String(Math.round(n * 100) / 100);

export function scaleMarks(o: ScaleOptions): ScaleMark[] {
  const span = o.max - o.min;

  const n =
    o.segments !== undefined && Number.isFinite(o.segments)
      ? Math.round(o.segments)
      : 0;

  const numbered =
    o.tickLabels === true && n > 0 && Number.isFinite(span) && span > 0;

  const marks: ScaleMark[] = [];

  if (numbered) {
    for (let k = 0; k <= n; k++) {
      const mark: ScaleMark = {
        at: k / n,
        text: round2(o.min + (span * k) / n),
      };

      if (k === 0) mark.edge = "start";
      if (k === n) mark.edge = "end";

      marks.push(mark);
    }
  }

  const setEnd = (at: 0 | 1, text: string, edge: "start" | "end"): void => {
    const existing = marks.find((m) => m.at === at);

    if (existing) existing.text = text;
    else marks.push({ at, text, edge });
  };

  if (o.minLabel !== undefined) setEnd(0, o.minLabel, "start");
  if (o.maxLabel !== undefined) setEnd(1, o.maxLabel, "end");

  return marks.sort((a, b) => a.at - b.at);
}
