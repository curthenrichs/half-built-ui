/* Shared plate-window chrome, built for the fluid path player and
   generalized for shared use: dialog + veil, corner-stroked zone, ink
   plate, boxed labels, close, and the available space every consumer
   sizes against (setStage). Consumers: the image lightbox
   (legacyPrefix "lb" keeps its old class names alive), the path
   player, and the plate frame's enlarge box. */

import { ICON_X } from "./core/icons";

export interface PlateModalRefs {
  dialog: HTMLDialogElement;
  zone: HTMLDivElement;
  plate: HTMLDivElement;
  closeBtn: HTMLButtonElement;
  addLabel: (
    pos: "topLeft" | "bottomLeft" | "bottomRight",
    className?: string,
  ) => HTMLSpanElement;
  open: (opener: HTMLElement | null) => void;
  close: () => void;
  isOpen: () => boolean;
}

/* The available space, in CSS px: the plate's largest outer box (the
   dialog less its own padding, the gutter, and the zone's padding) and its largest content box (less the
   plate's padding and border as well). Never negative. */
export interface Stage {
  plateW: number;
  plateH: number;
  stageW: number;
  stageH: number;
}

export function measureStage(
  dialog: HTMLElement,
  zone: HTMLElement,
  plate: HTMLElement,
): Stage {
  const win = dialog.ownerDocument.defaultView;
  const px = (v: string | undefined): number => Number.parseFloat(v ?? "") || 0;
  const d = win?.getComputedStyle(dialog);
  const z = win?.getComputedStyle(zone);
  const p = win?.getComputedStyle(plate);

  const plateW = Math.max(
    0,
    dialog.clientWidth -
      px(d?.paddingLeft) -
      px(d?.paddingRight) -
      px(z?.paddingLeft) -
      px(z?.paddingRight),
  );

  const plateH = Math.max(
    0,
    dialog.clientHeight -
      px(d?.paddingTop) -
      px(d?.paddingBottom) -
      px(z?.paddingTop) -
      px(z?.paddingBottom),
  );

  const insetW =
    px(p?.paddingLeft) +
    px(p?.paddingRight) +
    px(p?.borderLeftWidth) +
    px(p?.borderRightWidth);

  const insetH =
    px(p?.paddingTop) +
    px(p?.paddingBottom) +
    px(p?.borderTopWidth) +
    px(p?.borderBottomWidth);

  return {
    plateW,
    plateH,
    stageW: Math.max(0, plateW - insetW),
    stageH: Math.max(0, plateH - insetH),
  };
}

const POS_CLASS = {
  topLeft: "pm-label-tl",
  bottomLeft: "pm-label-bl",
  bottomRight: "pm-label-br",
} as const;

export function buildPlateModal(
  doc: Document,
  opts: { ariaLabel: string; legacyPrefix?: string; closeLabel?: string },
): PlateModalRefs {
  const { closeLabel = "Close" } = opts;

  const legacy = (name: string): string[] =>
    opts.legacyPrefix
      ? [`pm-${name}`, `${opts.legacyPrefix}-${name}`]
      : [`pm-${name}`];

  const dialog = doc.createElement("dialog");
  dialog.classList.add(...legacy("dialog"));
  dialog.setAttribute("aria-label", opts.ariaLabel);

  const zone = doc.createElement("div");
  zone.classList.add(...legacy("zone"));

  for (const c of ["tl", "tr", "bl", "br"]) {
    const corner = doc.createElement("div");
    corner.classList.add(...legacy("corner"), ...legacy(`c-${c}`));
    zone.append(corner);
  }

  const plate = doc.createElement("div");
  plate.classList.add(...legacy("plate"), "bracket-frame");

  const closeBtn = doc.createElement("button");
  closeBtn.type = "button";
  closeBtn.classList.add(...legacy("close"), "icon-box");
  closeBtn.setAttribute("aria-label", closeLabel);
  closeBtn.innerHTML = ICON_X;
  plate.append(closeBtn);

  zone.append(plate);
  dialog.append(zone);
  doc.body.append(dialog);

  let opener: HTMLElement | null = null;
  /* The page scroll lock (overflow: hidden via html.pm-open, see
     plate-modal.css). Cleared on the dialog's close event so every
     path out (close box, veil click, Escape, a consumer's close())
     unlocks it. */
  const root = doc.documentElement;

  /* Sets the available space on the dialog (plate-modal.css reads
     it). Registered on resize while open, before any consumer's own
     resize handler (they register after open), so a consumer that
     measures its content on resize sees the new space. */
  const setStage = (): void => {
    const s = measureStage(dialog, zone, plate);

    for (const [name, value] of [
      ["--pm-plate-w", s.plateW],
      ["--pm-plate-h", s.plateH],
      ["--pm-stage-w", s.stageW],
      ["--pm-stage-h", s.stageH],
    ] as const) {
      dialog.style.setProperty(name, `${String(value)}px`);
    }
  };

  const win = doc.defaultView;

  closeBtn.addEventListener("click", () => {
    dialog.close();
  });

  dialog.addEventListener("close", () => {
    win?.removeEventListener("resize", setStage);
    root.classList.remove("pm-open");
    opener?.focus();
  });

  /* The dialog fills the viewport; a veil click targets the dialog
     element itself (everything inside the zone targets a descendant).
     Checked by identity, not zone.contains: a handler that swaps a
     button's innerHTML detaches the click's target mid-bubble, and a
     detached node is contained by nothing, which read as a veil click
     and closed the dialog under the pause button (found 2026-08-23). */
  /* A click targets the nearest common ancestor of press and release,
     so a drag from inside the plate that ends on the veil arrives here
     targeted at the dialog. Only a press that also began on the veil
     closes. */
  let pressOnVeil = false;

  dialog.addEventListener("pointerdown", (ev) => {
    pressOnVeil = ev.target === dialog;
  });

  dialog.addEventListener("click", (ev) => {
    if (ev.target === dialog && pressOnVeil) dialog.close();
    pressOnVeil = false;
  });

  const addLabel = (
    pos: "topLeft" | "bottomLeft" | "bottomRight",
    className?: string,
  ): HTMLSpanElement => {
    const span = doc.createElement("span");

    span.classList.add(
      "pm-label",
      POS_CLASS[pos],
      "boxed-label",
      "micro-label",
    );

    if (className) span.classList.add(...className.split(" "));
    plate.append(span);
    return span;
  };

  return {
    dialog,
    zone,
    plate,
    closeBtn,
    addLabel,
    open: (o) => {
      opener = o;
      dialog.showModal();
      root.classList.add("pm-open");
      setStage();
      win?.addEventListener("resize", setStage);
    },
    close: () => {
      dialog.close();
    },
    isOpen: () => dialog.open,
  };
}
