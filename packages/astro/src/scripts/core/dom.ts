/* Small DOM builders shared by the islands: el() came from the
   search page's inline script, iconButton() from lightbox.ts. One home,
   per the review's Islands findings; the deliberately-not-included
   focus trap stays not included (native <dialog> owns that). */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function iconButton(
  doc: Document,
  className: string,
  label: string,
  svg: string,
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.setAttribute("aria-label", label);
  btn.innerHTML = svg;
  return btn;
}

/* Every island's root.ownerDocument ?? (root as Document) fallback, in one
   place: a root that is itself a Document (no
   ownerDocument) resolves to itself. */
export function docOf(root: ParentNode): Document {
  return root.ownerDocument ?? (root as Document);
}

/* Every write to a live region goes through here. New words are written
   as they are. The same words again are not a change a screen reader
   hears, so they gain (or lose) a trailing no-break space: the text
   changes and is spoken, and sounds the same. The region is never
   emptied on the way; VoiceOver spoke a clear as a blank and dropped the
   words that followed it (screen-reader trial, 2026-11-29). WordPress's
   wp.a11y.speak repeats a message the same way. */
const NBSP = String.fromCharCode(0xa0);

export function announce(region: HTMLElement, text: string): void {
  const current = region.textContent;
  const bare = current.endsWith(NBSP) ? current.slice(0, -1) : current;

  if (text === "" || bare !== text) {
    region.textContent = text;
  } else {
    region.textContent = current.endsWith(NBSP) ? text : `${text}${NBSP}`;
  }
}
