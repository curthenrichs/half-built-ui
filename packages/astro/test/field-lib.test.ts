/* Field's pure helpers: the slider's tick count and the merge of its
   tick style with a consumer's own style. */
import { describe, it, expect } from "vitest";
import { rangeTicks, mergeStyle } from "../src/lib/field";

describe("Field helpers", () => {
  it("rangeTicks rounds a slider's segments, and 0 or less means a plain bar", () => {
    expect(rangeTicks("range", 5)).toBe(5);
    expect(rangeTicks("range", 4.6)).toBe(5);
    expect(rangeTicks("range", 0)).toBeUndefined();
    expect(rangeTicks("range", -2)).toBeUndefined();
    expect(rangeTicks("range", undefined)).toBeUndefined();
    expect(rangeTicks("range", Number.NaN)).toBeUndefined();
  });

  it("rangeTicks ignores segments on anything but a slider", () => {
    expect(rangeTicks("text", 5)).toBeUndefined();
  });

  it("mergeStyle keeps both the tick count and a consumer's style", () => {
    expect(mergeStyle("--range-segments: 5;", "accent-color: red")).toBe(
      "--range-segments: 5; accent-color: red",
    );

    expect(mergeStyle(undefined, "accent-color: red")).toBe(
      "accent-color: red",
    );

    expect(mergeStyle("--range-segments: 5;", undefined)).toBe(
      "--range-segments: 5;",
    );

    expect(mergeStyle(undefined, undefined)).toBeUndefined();
  });
});
