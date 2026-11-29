// @vitest-environment jsdom
/* DOM runtime test for the range-fill island: it keeps --range-fill on
   each .field-range at the value's share of min..max, so the track can
   paint the filled part in engines that have no native progress
   pseudo-element. */
import { describe, it, expect, beforeEach } from "vitest";
import { mountRangeFill } from "../src/scripts/range-fill";

const fill = (el: HTMLInputElement): string =>
  el.style.getPropertyValue("--range-fill");

describe("range-fill island (DOM runtime)", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input class="field-range" id="a" type="range" min="0" max="10" value="3" />
      <input class="field-range" id="b" type="range" value="50" />
      <input class="field-range" id="c" type="range" min="5" max="5" value="5" />
      <input id="other" type="range" value="20" />`;
  });

  const el = (id: string): HTMLInputElement =>
    document.getElementById(id) as HTMLInputElement;

  it("sets each house slider's fill to its value's share of the range", () => {
    mountRangeFill(document);

    expect(fill(el("a"))).toBe("30%");
    expect(fill(el("b"))).toBe("50%");
  });

  it("reads an empty range as no fill rather than NaN", () => {
    mountRangeFill(document);

    expect(fill(el("c"))).toBe("0%");
  });

  it("leaves a range without the class alone", () => {
    mountRangeFill(document);

    expect(fill(el("other"))).toBe("");
  });

  it("follows the value as it moves", () => {
    mountRangeFill(document);

    el("a").value = "7";
    el("a").dispatchEvent(new Event("input", { bubbles: true }));

    expect(fill(el("a"))).toBe("70%");
  });

  it("a form reset repaints the fill at the reset value", async () => {
    document.body.innerHTML = `<form><input class="field-range" id="r" type="range" min="0" max="10" value="3" /></form>`;
    mountRangeFill(document);
    el("r").value = "8";
    el("r").dispatchEvent(new Event("input", { bubbles: true }));
    expect(fill(el("r"))).toBe("80%");

    el("r").form?.reset();
    await new Promise((done) => setTimeout(done, 0));

    expect(fill(el("r"))).toBe("30%");
  });

  it("mounting twice is a no-op, and destroy stops following", () => {
    const first = mountRangeFill(document);
    const second = mountRangeFill(document);

    second.destroy();
    el("a").value = "9";
    el("a").dispatchEvent(new Event("input", { bubbles: true }));
    expect(fill(el("a"))).toBe("90%");

    first.destroy();
    el("a").value = "1";
    el("a").dispatchEvent(new Event("input", { bubbles: true }));
    expect(fill(el("a"))).toBe("90%");
    expect(el("a").hasAttribute("data-island-range-fill")).toBe(false);
  });
});
