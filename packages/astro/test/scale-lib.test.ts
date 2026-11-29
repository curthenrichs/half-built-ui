/* The scale under a Meter or a slider: where each label sits (a
   fraction of the bar) and what it says. */
import { describe, it, expect } from "vitest";
import { scaleMarks } from "../src/lib/scale";

describe("scaleMarks", () => {
  it("nothing asked for, nothing drawn", () => {
    expect(scaleMarks({ min: 0, max: 10, segments: 5 })).toEqual([]);
  });

  it("min and max labels alone, with or without segments", () => {
    expect(
      scaleMarks({ min: 0, max: 10, minLabel: "Low", maxLabel: "High" }),
    ).toEqual([
      { at: 0, text: "Low", edge: "start" },
      { at: 1, text: "High", edge: "end" },
    ]);

    expect(scaleMarks({ min: 0, max: 10, maxLabel: "Full" })).toEqual([
      { at: 1, text: "Full", edge: "end" },
    ]);
  });

  it("tick labels number every segment boundary, ends included", () => {
    expect(
      scaleMarks({ min: 0, max: 10, segments: 4, tickLabels: true }),
    ).toEqual([
      { at: 0, text: "0", edge: "start" },
      { at: 0.25, text: "2.5" },
      { at: 0.5, text: "5" },
      { at: 0.75, text: "7.5" },
      { at: 1, text: "10", edge: "end" },
    ]);
  });

  it("min and max labels replace the end numbers", () => {
    expect(
      scaleMarks({
        min: 1,
        max: 5,
        segments: 4,
        tickLabels: true,
        minLabel: "Quiet",
        maxLabel: "Loud",
      }).map((m) => m.text),
    ).toEqual(["Quiet", "2", "3", "4", "Loud"]);
  });

  it("tick labels need segments; numbers round to two places", () => {
    expect(scaleMarks({ min: 0, max: 10, tickLabels: true })).toEqual([]);

    expect(
      scaleMarks({ min: 0, max: 1, segments: 3, tickLabels: true }).map(
        (m) => m.text,
      ),
    ).toEqual(["0", "0.33", "0.67", "1"]);
  });

  it("a bad range draws no numbers", () => {
    expect(
      scaleMarks({ min: 5, max: 5, segments: 2, tickLabels: true }),
    ).toEqual([]);

    expect(
      scaleMarks({ min: 0, max: Number.NaN, segments: 2, tickLabels: true }),
    ).toEqual([]);
  });
});
