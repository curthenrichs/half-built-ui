// @vitest-environment jsdom
/* announce(): the one way an island writes to a live region. The
   screen-reader trial (2026-11-29) showed the old clear-then-set repeat
   failing in VoiceOver: it spoke the clear as an empty phrase and
   dropped the same words arriving 100ms later. */
import { describe, it, expect } from "vitest";
import { announce } from "../src/scripts/core/dom";

const NBSP = " ";

function region(): HTMLElement {
  document.body.innerHTML = `<p role="status"></p>`;
  const el = document.querySelector<HTMLElement>("[role=status]");
  if (!el) throw new Error("no region");
  return el;
}

describe("announce", () => {
  it("writes new words as they are", () => {
    const el = region();
    announce(el, "Saved.");
    expect(el.textContent).toBe("Saved.");
    announce(el, "Failed.");
    expect(el.textContent).toBe("Failed.");
  });

  it("the same words again still change the text, by a trailing no-break space", () => {
    const el = region();
    announce(el, "Saved.");
    announce(el, "Saved.");
    expect(el.textContent).toBe(`Saved.${NBSP}`);
    announce(el, "Saved.");
    expect(el.textContent).toBe("Saved.");
  });

  it("never empties the region on the way, so no reader speaks a blank", () => {
    const el = region();
    announce(el, "Saved.");
    const seen: string[] = [];

    new MutationObserver(() => {
      seen.push(el.textContent);
    }).observe(el, { childList: true, characterData: true, subtree: true });

    announce(el, "Saved.");

    return Promise.resolve().then(() => {
      expect(seen).toEqual([`Saved.${NBSP}`]);
    });
  });

  it("an empty string clears the region", () => {
    const el = region();
    announce(el, "Saved.");
    announce(el, "");
    expect(el.textContent).toBe("");
  });
});
