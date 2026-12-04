/* Generic transport-and-timeline player over a plate-modal. Knows nothing about fluids: samples, tracks, and the
   sink come from the caller, and the sample type S is the caller's
   too; the player only indexes the array and hands samples to the
   sink. Scrubbing is the caller's choice (config.scrub, off unless
   asked for): a stage that is a pure function of time can seek, a
   simulation that cannot rewind leaves it off. */
import { buildPlateModal } from "./plate-modal";
import { createFrameLoop } from "./core/frame-loop";
import { BP_PHONE_MAX } from "./core/breakpoints";
import { ICON_PLAY, ICON_PAUSE, ICON_ROTATE_CCW } from "./core/icons";
import {
  playheadX,
  formatReadout,
  formatPosition,
  columnIndex,
} from "./path-player-math";
import {
  type Painter,
  paintBand,
  paintLines,
  paintLabelChip,
  paintAxis,
  INK,
} from "./path-player-paint";

const AXIS_H = 14;
const TRACK_GAP = 5;
/* Caption ids: one player per page today, but aria-controls needs a
   unique target if a second ever lands. */
let captionSeq = 0;

export interface BandTrack {
  kind: "band";
  height: number;
  /* Painted as a small chip at the track's top-left, naming the track
     the way the modal caption refers to it (FEED, PATH). */
  label?: string;
  colorAt: (i: number) => { r: number; g: number; b: number };
  envelopeAt: (i: number) => number;
}
export interface LinesTrack {
  kind: "lines";
  height: number;
  label?: string;
  series: { label: string; values: number[]; cssVar: string }[];
  regions: { t0: number; t1: number }[];
  ticks: { t: number; label: string }[];
}
export type TrackSpec = BandTrack | LinesTrack;

export interface PathPlayerConfig<S> {
  title: string;
  source: string;
  caption: string;
  duration: number;
  samples: S[];
  tracks: TrackSpec[];
  buildStage: (viewbox: HTMLElement) => boolean | undefined;
  sink: {
    start: (s: S) => void;
    move: (s: S) => void;
    stop: () => void;
    pause?: () => void;
    resume?: () => void;
  };
  /* Drag or keyboard seeking on the timeline, off unless true. The
     sink then gets start at the seek point and move along a drag, so
     turn it on only when the stage can show any moment on demand. */
  scrub?: boolean;
  /* Transport, caption-toggle, and timeline text, defaulting to the
     English copy this player shipped with. A caller with its own site
     voice (or a future translation) overrides any of them. timeline
     names the seek slider and is used only with scrub on. */
  labels?: {
    play?: string;
    restart?: string;
    about?: string;
    timeline?: string;
  };
}

export interface PathPlayerHandle {
  open: (opener: HTMLElement | null) => void;
  close: () => void;
  isPlaying: () => boolean;
}

/* Transport state shared with the optional scrub handlers. */
interface TransportState {
  t: number;
  playing: boolean;
  lastIdx: number;
}

/* What the scrub handlers need from the player: its transport state,
   a seek that moves the clock and repaints, and the play toggle. */
interface ScrubHost {
  state: TransportState;
  duration: number;
  seek: (t: number, useStart: boolean) => void;
  setPlaying: (playing: boolean) => void;
}

/* The timeline as a slider: a drag pauses the clock and seeks along
   the strip, resuming on release if it was playing; the keys step it
   (arrows a hundredth of the duration, Page keys a tenth, Home and End
   to the ends). A key seek leaves the play state alone. */
function attachScrub(timeline: HTMLElement, host: ScrubHost): void {
  const { state, duration, seek, setPlaying } = host;
  let active = false;
  let wasPlaying = false;

  const timeAt = (ev: PointerEvent): number => {
    const rect = timeline.getBoundingClientRect();

    const frac = Math.max(
      0,
      Math.min(1, (ev.clientX - rect.left) / (rect.width || 1)),
    );

    return frac * duration;
  };

  timeline.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    active = true;
    wasPlaying = state.playing;
    state.playing = false;
    timeline.setPointerCapture(ev.pointerId);
    seek(timeAt(ev), true);
  });

  timeline.addEventListener("pointermove", (ev) => {
    if (!active) return;
    seek(timeAt(ev), false);
  });

  /* A cancel (the browser took the gesture, or capture was lost) ends
     the drag the same way a release does. */
  const end = (): void => {
    if (!active) return;
    active = false;
    setPlaying(wasPlaying);
  };

  timeline.addEventListener("pointerup", end);
  timeline.addEventListener("pointercancel", end);

  const KEY_STEP: Record<string, (t: number) => number> = {
    ArrowRight: (t) => t + duration / 100,
    ArrowUp: (t) => t + duration / 100,
    ArrowLeft: (t) => t - duration / 100,
    ArrowDown: (t) => t - duration / 100,
    PageUp: (t) => t + duration / 10,
    PageDown: (t) => t - duration / 10,
    Home: () => 0,
    End: () => duration,
  };

  timeline.addEventListener("keydown", (ev) => {
    if (!Object.hasOwn(KEY_STEP, ev.key)) return;
    ev.preventDefault();
    seek(KEY_STEP[ev.key](state.t), true);
    /* Paused, the sink is stopped again after it is placed, the way
       the end of a paused drag leaves it. */
    if (!state.playing) setPlaying(false);
  });
}

export function createPathPlayer<S>(
  doc: Document,
  config: PathPlayerConfig<S>,
): PathPlayerHandle {
  const {
    play = "Play or pause",
    restart = "Restart",
    about = "ABOUT",
    timeline: timelineLabel = "Timeline",
  } = config.labels ?? {};

  const pm = buildPlateModal(doc, { ariaLabel: config.title });
  pm.addLabel("topLeft", "pp-title").textContent = config.title;
  pm.addLabel("bottomLeft", "pp-source").textContent = config.source;
  const readout = pm.addLabel("bottomRight", "pp-readout");

  const viewbox = doc.createElement("div");
  viewbox.className = "pp-viewbox";
  const stageReady = config.buildStage(viewbox) !== false;

  /* Transport straddles the plate's bottom edge in the manner of the
     boxed labels (owner call 2026-08-23); the timeline gets the full
     plate width. */
  const transport = doc.createElement("div");
  transport.className = "pp-transport";
  const playBtn = doc.createElement("button");
  playBtn.type = "button";
  playBtn.className = "pp-play icon-box press-box";
  playBtn.setAttribute("aria-label", play);
  const restartBtn = doc.createElement("button");
  restartBtn.type = "button";
  restartBtn.className = "pp-restart icon-box press-box";
  restartBtn.setAttribute("aria-label", restart);
  restartBtn.innerHTML = ICON_ROTATE_CCW;
  playBtn.innerHTML = ICON_PLAY;
  playBtn.setAttribute("aria-pressed", "false");

  if (!stageReady) {
    playBtn.disabled = true;
    restartBtn.disabled = true;
  }

  const timeline = doc.createElement("div");
  timeline.className = "pp-timeline";
  const tracksCanvas = doc.createElement("canvas");
  tracksCanvas.className = "pp-tracks";
  timeline.append(tracksCanvas);
  transport.append(playBtn, restartBtn);

  const caption = doc.createElement("p");
  caption.className = "pp-caption";
  caption.id = `pp-caption-${String(++captionSeq)}`;
  caption.textContent = config.caption;

  /* Phones: the caption is the biggest discretionary block in the
     plate (nine lines at xs), so it hides behind a toggle until asked
     for. Wider viewports never see the
     toggle (path-player.css) and always see the caption. */
  const captionToggle = doc.createElement("button");
  captionToggle.type = "button";

  captionToggle.className =
    "pp-caption-toggle boxed-label micro-label press-box";

  captionToggle.textContent = about;
  captionToggle.setAttribute("aria-controls", caption.id);

  /* Same widening as the package's other matchMedia guards: jsdom has
     no matchMedia, and a bare typeof check reads as always-true to the
     lint. The query list type is widened too so a test stub without
     addEventListener is still valid. */
  interface PhoneQuery {
    matches: boolean;
    addEventListener?: (
      type: "change",
      cb: (ev: { matches: boolean }) => void,
    ) => void;
  }

  const phoneQuery = (): PhoneQuery | null => {
    const mediaQuery = (
      globalThis as { matchMedia?: (q: string) => PhoneQuery }
    ).matchMedia;

    if (!mediaQuery) return null;

    return mediaQuery.call(globalThis, `(max-width: ${BP_PHONE_MAX}px)`);
  };

  const phone = (): boolean => phoneQuery()?.matches ?? false;

  const setCaptionShown = (shown: boolean): void => {
    caption.hidden = !shown;
    captionToggle.setAttribute("aria-expanded", String(shown));
  };

  /* The square gets the height the rest of the plate leaves, so the
     rest is measured, whatever the caption's length (path-player.css
     holds a stand-in until then). A phone's caption is left out: it is
     hidden until asked for, and opening it scrolls the plate rather
     than shrinking the square. */
  const fitViewbox = (): void => {
    const shown = !caption.hidden;

    if (phone()) caption.hidden = true;

    const style = doc.defaultView?.getComputedStyle(pm.plate);

    const inner =
      pm.plate.clientHeight -
      parseFloat(style?.paddingTop ?? "0") -
      parseFloat(style?.paddingBottom ?? "0");

    const chrome = Math.ceil(inner - viewbox.offsetHeight);

    caption.hidden = !shown;

    if (chrome > 0) {
      viewbox.style.setProperty("--pp-chrome", `${String(chrome)}px`);
    }
  };

  captionToggle.addEventListener("click", () => {
    setCaptionShown(caption.hidden);
  });

  /* Rotating with the modal open crosses the breakpoint: follow it so
     a caption hidden in portrait is not stranded behind a toggle that
     landscape no longer shows (final review 2026-08-26). */
  phoneQuery()?.addEventListener?.("change", (ev) => {
    setCaptionShown(!ev.matches);
    fitViewbox();
  });

  /* pp-plate scopes the player's narrow-viewport flex reflow without
     touching the lightbox's shared pm-plate rules. */
  pm.plate.classList.add("pp-plate");
  pm.plate.append(viewbox, timeline, captionToggle, caption, transport);

  const state: TransportState = { t: 0, playing: false, lastIdx: -1 };

  /* Without a stage there is nothing to seek: the transport is
     disabled, and the timeline stays a plain strip. */
  const scrubbing = config.scrub === true && stageReady;

  /* All tracks, their gaps, and the axis: the canvas's CSS height. */
  const timelineHeight =
    config.tracks.reduce((h, tr) => h + tr.height + TRACK_GAP, 0) + AXIS_H;

  tracksCanvas.style.height = `${String(timelineHeight)}px`;

  let staticTracks: HTMLCanvasElement | null = null;

  const dpr = (): number => doc.defaultView?.devicePixelRatio ?? 1;

  const sampleIndexAt = (t: number): number =>
    columnIndex(t, config.duration, config.samples.length);

  const cssColor = (v: string): string =>
    (doc.defaultView
      ?.getComputedStyle(doc.documentElement)
      .getPropertyValue(v)
      .trim() ??
      "") ||
    INK;

  /* The tracks, axis, chips, and labels never change while the modal
     is open, so they paint once to an offscreen canvas at layout time;
     drawFrame stamps it and draws the playhead over it. */
  function paintStatic(width: number, scale: number): HTMLCanvasElement | null {
    const off = doc.createElement("canvas");
    off.width = Math.floor(width * scale);
    off.height = Math.floor(timelineHeight * scale);
    const ctx = off.getContext("2d");
    if (!ctx) return null; // jsdom: geometry is tested; painting is not
    ctx.scale(scale, scale);

    /* The tracks follow the theme: paper is the field well, ink and rule
       the theme's own, so the strip reads as part of the plate by day
       and by night (owner call 2026-08-26). */
    const p: Painter = {
      ctx,
      width,
      xAt: (t) => playheadX(t, config.duration, width),
      cssColor,
      paper: cssColor("--well"),
      ink: cssColor("--ink"),
      rule: cssColor("--rule"),
    };

    let top = 0;

    for (const track of config.tracks) {
      if (track.kind === "band") {
        paintBand(p, track, top, config.samples.length);
      } else paintLines(p, track, top);
      if (track.label) paintLabelChip(p, track.label, top);
      top += track.height + TRACK_GAP;
    }

    paintAxis(p, top, config.duration);
    return off;
  }

  function layoutTracks(): void {
    const scale = dpr();
    const w = timeline.clientWidth || 600;
    tracksCanvas.width = Math.floor(w * scale);
    tracksCanvas.height = Math.floor(timelineHeight * scale);
    staticTracks = paintStatic(w, scale);
  }

  /* The timeline canvas is CSS-width-driven, and its offscreen static
     layer is baked at a fixed pixel width; a change to the plate
     modal's space while open (the window, or the dialog's own
     scrollbar) leaves it stale until the next close/open round trip
     unless it re-lays here. */
  const onResize = (): void => {
    fitViewbox();
    layoutTracks();
    drawFrame();
  };

  pm.onStage(onResize);

  function drawFrame(): void {
    const ctx = tracksCanvas.getContext("2d");
    if (!ctx || !staticTracks) return;
    const scale = dpr();
    ctx.clearRect(0, 0, tracksCanvas.width, tracksCanvas.height);
    ctx.drawImage(staticTracks, 0, 0);
    const px = playheadX(state.t, config.duration, tracksCanvas.width / scale);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.strokeStyle = cssColor("--ink");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, timelineHeight - AXIS_H);
    ctx.stroke();
    ctx.restore();
  }

  function applyCurrent(useStart: boolean): void {
    const idx = sampleIndexAt(state.t);
    if (idx === state.lastIdx && !useStart) return;
    state.lastIdx = idx;
    const s = config.samples[idx];
    if (useStart) config.sink.start(s);
    else config.sink.move(s);
  }

  /* Old shape of this function was tick(now): computed dt itself from
     now/state.lastNow and re-armed its own requestAnimationFrame. The
     frame loop now owns the clock and the scheduling; this is just the
     per-frame body. dt is 0 on the first frame after any loop.start(),
     which preserves the old skip-first-frame behavior without a
     dedicated lastNow field. */
  /* The slider's value, kept in step with the clock while scrubbing
     is on. A screen reader announces each change on a focused slider,
     so playback moves it in whole seconds; a seek or a pause writes the
     exact time. Written only when it changes. */
  let shownPosition = "";

  function syncPosition(): void {
    if (!scrubbing) return;
    const t = state.playing ? Math.floor(state.t) : state.t;
    const now = String(Math.round(t * 100) / 100);
    if (now === shownPosition) return;
    shownPosition = now;
    timeline.setAttribute("aria-valuenow", now);
    timeline.setAttribute("aria-valuetext", formatPosition(t, config.duration));
  }

  function frame(dt: number): void {
    if (state.playing) {
      state.t += dt;

      if (state.t >= config.duration) {
        state.t -= config.duration;
        applyCurrent(true); // teleport at the wrap, no smear
      } else {
        applyCurrent(false);
      }
    }

    drawFrame();
    readout.textContent = formatReadout(state.t, config.duration);
    syncPosition();
  }

  /* Cast, not an optional fallback: this player is always built against
     a live document (same idiom the reduced-motion check below uses for
     doc.defaultView). Only the frame loop's own rAF/cAF calls need this;
     jsdom's stub in tests supplies them on the same window object. */
  const win = doc.defaultView as Window;
  const loop = createFrameLoop(win, frame, { clamp: 0.1, firstDt: 0 });

  /* Visibility pause: the loop halts while the tab is hidden
     and resumes when it returns with the dialog still open. Playback
     state is untouched; the frame loop's clock reset means the hidden
     gap never arrives as one giant dt. Registered once at build and
     never removed: the player has no destroy path and stays reopenable
     for the life of the page. */
  function onVisibility(): void {
    if (doc.hidden) loop.stop();
    else if (pm.dialog.hasAttribute("open")) loop.start();
  }

  doc.addEventListener("visibilitychange", onVisibility);

  function setPlaying(playing: boolean): void {
    state.playing = playing;
    playBtn.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    playBtn.setAttribute("aria-pressed", `${playing}`);
    if (playing) applyCurrent(true);
    else config.sink.stop();
    syncPosition();
  }

  playBtn.addEventListener("click", () => {
    setPlaying(!state.playing);
  });

  restartBtn.addEventListener("click", () => {
    state.t = 0;
    applyCurrent(true);
  });

  pm.dialog.addEventListener("keydown", (ev) => {
    /* Space on a button is its native activation; handling it here too
       would toggle twice in one stroke. */
    if (ev.key === " " && !(ev.target instanceof HTMLButtonElement)) {
      ev.preventDefault();
      setPlaying(!state.playing);
    }
  });

  pm.dialog.addEventListener("close", () => {
    setPlaying(false);
    loop.stop();
    config.sink.pause?.();
  });

  if (scrubbing) {
    timeline.tabIndex = 0;
    timeline.setAttribute("role", "slider");
    timeline.setAttribute("aria-label", timelineLabel);
    timeline.setAttribute("aria-valuemin", "0");
    timeline.setAttribute("aria-valuemax", String(config.duration));
    syncPosition();

    attachScrub(timeline, {
      state,
      duration: config.duration,
      /* A seek repaints at once rather than waiting on the next frame. */
      seek: (t, useStart) => {
        state.t = Math.max(0, Math.min(config.duration, t));
        applyCurrent(useStart);
        drawFrame();
        readout.textContent = formatReadout(state.t, config.duration);
        syncPosition();
      },
      setPlaying,
    });
  }

  return {
    open: (opener) => {
      loop.stop();
      pm.open(opener);
      setCaptionShown(!phone());
      fitViewbox();
      layoutTracks();
      readout.textContent = formatReadout(state.t, config.duration);
      config.sink.resume?.();

      /* Reduced motion: open paused; the transport still plays on demand.
         jsdom has no matchMedia, hence the widened type (same guard used
         elsewhere in this file). Kept separate from the frame loop's
         `win`, which is cast non-null: this one must stay optional so a
         matchMedia-less jsdom does not throw. */
      const mmWin = doc.defaultView as {
        matchMedia?: typeof window.matchMedia;
      } | null;

      const reduced = mmWin?.matchMedia
        ? mmWin.matchMedia("(prefers-reduced-motion: reduce)").matches
        : false;

      if (stageReady && !reduced) setPlaying(true);
      loop.start();
    },
    close: () => {
      pm.close();
    },
    isPlaying: () => state.playing,
  };
}
