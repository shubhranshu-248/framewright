import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, Film, Headphones, Layers, Lock, LockOpen, Music, Shapes, SquarePlay, Type, Volume2, VolumeX } from "lucide-react";
import { useTrackSize } from "../../state/track-size";
import { clipTip } from "../../timeline/clip-tip";
import "../../styles/clip-tip.css";
import { useTimelineViewport } from "../../state/timeline-viewport";
import { liveSnapTargets } from "../../state/snapping";
import { boxSelection, clipsInBox, normBox, type Box } from "../../timeline/marquee";
import "../../styles/marquee.css";
import "../../styles/shapes.css";
import "../../styles/compound.css";
import { END_SCREEN_SECS, endScreenStyles, shapePreset } from "../../player/shapes";
import { PARTICLE_NAMES, defaultParticleCount } from "../../player/particles";
import { VISUAL_NAMES, visualPreset } from "../../player/visualiser";
import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView, type TitleParticles, type TitleStyle, type TrackView } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { player, usePlayback } from "../../player/playback-store";
import { rateFor, stretchLimits } from "../../timeline/rate";
import { timecode, timelineEnd } from "../../player/resolve";
import { useSelection } from "../../state/selection";
import { focusTitleText } from "./Inspector";
import { MEDIA_DRAG_TYPE, dropPlan } from "../../timeline/drop";
import { isSequenceMedia } from "../../player/compound";
import { closeCompound, openCompound, timelineDepth } from "../../state/compound";
import { closedUp, magneticSlot, useMagnetic } from "../../state/magnetic";
import { closeGapPlan, closeGapsPlan, gapAt, gapStillThere, type Gap } from "../../timeline/gaps";
import "../../styles/gap-select.css";
import { ClipMenu } from "./ClipMenu";
import { requestTimelineMedia, useTimelineMedia } from "../../state/timeline-media";
import { draw, readTheme, titleLabel, type Ghost, type Theme } from "../../timeline/draw";
import { useTimelineRange } from "../../state/timeline-range";
import { clamp, slideRange, slipRange } from "../../timeline/slip";
import { dragReadout } from "../../timeline/readout";
import { fadeFromDrag, fadeReadout, knobUnder, type FadeEdge } from "../../timeline/fades";
import {
  contentHeight,
  fits,
  hitTest,
  rowAt,
  rows,
  secsAt,
  scrubSnap,
  snapShift,
  snapTargets,
  span,
  toFrame,
  xOf,
  zoomAt,
} from "../../timeline/layout";

/** A 5-second title at the playhead, selected so the inspector can edit it. */
export function addTitleAtPlayhead(): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const id = s.addTitle("Title", secondsToFlicks(usePlayback.getState().t), secondsToFlicks(5), useSelection.getState().track ?? undefined);
    focusTitleText(id);
    useSelection.getState().select(id);
    useProject.setState({ notice: "Added a title: type its text in the Inspector" });
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

export type ShapeKind = Parameters<typeof shapePreset>[0];
export const SHAPE_MENU: { kind: ShapeKind; label: string }[] = [
  { kind: "lower", label: "Lower third" },
  { kind: "box", label: "Box" },
  { kind: "circle", label: "Circle" },
  { kind: "line", label: "Line" },
  { kind: "arrow", label: "Arrow" },
  { kind: "progress", label: "Progress bar (whole video, split at chapters)" },
  { kind: "bars", label: "Cinema bars (2.39:1, whole video)" },
  { kind: "subscribe", label: "Subscribe button" },
  { kind: "follow", label: "Follow me" },
];
export const PARTICLE_MENU: TitleParticles[] = ["snow", "confetti", "sparks", "bubbles", "dust", "rain", "leaks"];

export const VISUAL_MENU = Object.keys(VISUAL_NAMES) as (keyof typeof VISUAL_NAMES)[];

/** An audio visualiser over the clip under the playhead (or 10 s), selected. */
export function addVisualiserAtPlayhead(kind: keyof typeof VISUAL_NAMES): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const v = s.view();
    const t = usePlayback.getState().t;
    // Last as long as the sound under the playhead, so an audiogram is one click.
    const under = v.tracks
      .filter((tr) => tr.kind === "audio")
      .flatMap((tr) => tr.clips)
      .find((c) => flicksToSeconds(c.start) <= t && t < flicksToSeconds(c.start + c.duration));
    const end = under ? flicksToSeconds(under.start + under.duration) : t + 10;
    const id = s.addStyledTitle(visualPreset(kind, v.width / v.height), secondsToFlicks(t), secondsToFlicks(Math.max(1, end - t)), "Add visualiser", useSelection.getState().track ?? undefined);
    useSelection.getState().select(id);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** 5 seconds of particles over the whole frame at the playhead, selected. */
export function addParticlesAtPlayhead(kind: TitleParticles): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const style: TitleStyle = { text: "", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, particles: kind, particleCount: defaultParticleCount(kind), particleColor: "" };
    const id = s.addStyledTitle(style, secondsToFlicks(usePlayback.getState().t), secondsToFlicks(5), "Add particles", useSelection.getState().track ?? undefined);
    useSelection.getState().select(id);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** A 5-second shape (or lower third) at the playhead, selected for editing. */
export function addShapeAtPlayhead(kind: ShapeKind): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const v = s.view();
    const style = shapePreset(kind, v.width / v.height);
    // A progress bar runs the whole video, over everything.
    const whole = kind === "progress" || kind === "bars";
    const end = timelineEnd(v);
    const id = whole
      ? s.addStyledTitle(style, 0, secondsToFlicks(end > 0 ? end : 5), kind === "bars" ? "Add cinema bars" : "Add progress bar")
      : s.addStyledTitle(style, secondsToFlicks(usePlayback.getState().t), secondsToFlicks(5), kind === "lower" ? "Add lower third" : kind === "subscribe" || kind === "follow" ? "Add call to action" : "Add shape", useSelection.getState().track ?? undefined);
    useSelection.getState().select(id);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** An end screen over the last END_SCREEN_SECS of the video (or from the start of a short one), one undo step. */
export function addEndScreen(): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const v = s.view();
    const end = timelineEnd(v);
    const start = Math.max(0, end - END_SCREEN_SECS);
    const ids = s.stackTitles(endScreenStyles(v.width / v.height), secondsToFlicks(start), secondsToFlicks(END_SCREEN_SECS), "Add end screen");
    useSelection.getState().select(ids[0]!);
    useProject.setState({ notice: "End screen added: put your next videos under the two frames" });
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

export const TIMER_MENU = [
  { label: "Countdown timer", text: "{countdown}", size: 200, y: 500 },
  { label: "Running clock", text: "{elapsed}", size: 72, y: 120 },
  { label: "Chapter name", text: "{chapter}", size: 56, y: 880 },
];

/** A 10-second title whose text fills in as it plays (see title-tokens), at the playhead, selected. */
export function addTimerAtPlayhead(text: string, size: number, y: number): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const style: TitleStyle = { text, size, color: "#ffffff", x: 500, y, backdrop: false, weight: 700, font: "mono", shadow: 40 };
    const id = s.addStyledTitle(style, secondsToFlicks(usePlayback.getState().t), secondsToFlicks(10), "Add timer", useSelection.getState().track ?? undefined);
    useSelection.getState().select(id);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** A 5-second adjustment layer at the playhead, selected for grading. */
export function addAdjustmentAtPlayhead(): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    const id = s.addAdjustment(secondsToFlicks(usePlayback.getState().t), secondsToFlicks(5), useSelection.getState().track ?? undefined);
    useSelection.getState().select(id);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** Zoom and scroll outlive page switches, like the rest of the edit page. */
const useViewport = useTimelineViewport;

type Drag =
  | { mode: "scrub" }
  | {
      /** slip = Alt+drag a clip's body (other media, same place); slide = Alt+Shift+drag (move between neighbours). */
      mode: "move" | "head" | "tail" | "slip" | "slide";
      /** Edge drags: plain trim, Alt = ripple trim, Ctrl/Cmd = roll the cut, Shift on the end = rate stretch. */
      edit: "trim" | "ripple" | "roll" | "rate";
      /** For a roll, the clip on the other side of the cut. */
      partner?: ClipView;
      clip: ClipView;
      track: TrackView;
      /** Seconds between the pointer and the clip start when grabbed. */
      grab: number;
      x0: number;
      y0: number;
      started: boolean;
    };

const DRAG_START_PX = 3;

/**
 * Canvas timeline (P3-04): the track headers are buttons, the lanes are one
 * canvas. Drag a clip to move it (to another track of the same kind too),
 * drag its edges to trim (Alt+drag ripples the rest of the track along,
 * Ctrl/Cmd+drag at a cut rolls it), Alt+drag a clip to slip it, Alt+Shift+drag
 * to slide it, click or drag the ruler to scrub. Ctrl+wheel
 * zooms around the pointer; Shift+wheel or a sideways swipe scrolls time.
 * Every drop is one engine edit, so one undo step.
 */
export function Timeline() {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  const selectedAll = useSelection((s) => s.clips);
  const also = useMemo(() => new Set(selectedAll), [selectedAll]);
  const select = useSelection((s) => s.select);
  const target = useSelection((s) => s.track);
  const setTarget = useSelection((s) => s.target);
  const vp = useViewport();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const theme = useRef<Theme | null>(null);
  const drag = useRef<Drag | null>(null);
  /** A fade knob being dragged (kept apart from clip drags). */
  const fadeDrag = useRef<{ clip: ClipView; trackId: string; edge: FadeEdge; secs: number } | null>(null);
  /** A box dragged from an empty lane selects the clips it touches; a plain click there seeks. */
  const boxDrag = useRef<{ x0: number; y0: number; secs: number; click: boolean; add: boolean; before: string[]; started: boolean; lane?: TrackView } | null>(null);
  /** The empty stretch between clips picked by a click on it; Delete closes it up. */
  const [gap, setGap] = useState<Gap | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  /** The tooltip over a clip the pointer rests on: shown after a moment, gone on any press. */
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const tipWait = useRef<{ clip: string; timer: number } | null>(null);
  const hideTip = () => {
    if (tipWait.current) window.clearTimeout(tipWait.current.timer);
    tipWait.current = null;
    setTip(null);
  };
  // A zoom, a scroll or an edit moves the clips from under the tooltip.
  useEffect(() => hideTip(), [vp.pxPerSec, vp.scroll, view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    if (tipWait.current) window.clearTimeout(tipWait.current.timer);
  }, []);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const rangeIn = useTimelineRange((r) => r.in);
  const rangeOut = useTimelineRange((r) => r.out);
  const range = useMemo(() => ({ in: rangeIn, out: rangeOut }), [rangeIn, rangeOut]);
  const [width, setWidth] = useState(0);
  const [menu, setMenu] = useState<{ track: string; x: number; y: number } | null>(null);
  const [clipMenu, setClipMenu] = useState<{ clip: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const names = useMemo(() => new Map(view?.media.map((m) => [m.id, m.name]) ?? []), [view]);
  const stills = useMemo(() => new Set(view?.media.filter((m) => m.still).map((m) => m.id) ?? []), [view]);
  const compounds = useMemo(() => new Set(view?.media.filter(isSequenceMedia).map((m) => m.id) ?? []), [view]);
  const tm = useTimelineMedia();
  const pictures = useMemo(() => {
    const strips = new Map<string, NonNullable<(typeof tm.strips)[string]>>();
    const peaks = new Map<string, Uint8Array>();
    for (const m of view?.media ?? []) {
      const st = tm.strips[m.fingerprint];
      const pk = tm.peaks[m.fingerprint];
      if (st) strips.set(m.id, st);
      if (pk) peaks.set(m.id, pk);
    }
    return { strips, peaks };
  }, [view, tm]);

  // Build pictures and waveforms for media that is on the timeline.
  useEffect(() => {
    if (!view) return;
    const used = new Map<string, { video: boolean; audio: boolean }>();
    const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
    for (const t of view.tracks) {
      for (const c of t.clips) {
        const u = used.get(c.media) ?? { video: false, audio: false };
        if (t.kind === "video") {
          u.video = true;
          // A video clip with its own sound shows a waveform under its pictures.
          if (withSound.has(c.media) && !c.silent && !c.freeze) u.audio = true;
        } else u.audio = true;
        used.set(c.media, u);
      }
    }
    for (const m of view.media) {
      const u = used.get(m.id);
      if (u && !isSequenceMedia(m)) requestTimelineMedia(m.fingerprint, { ...u, durationSecs: flicksToSeconds(m.duration) });
    }
  }, [view]);
  // Rows are measured from the Track size setting: re-render when it changes.
  const trackSize = useTrackSize((s) => s.size);
  const height = view ? contentHeight(view) : 0;

  // Track the lane width.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      setWidth(el.clientWidth);
      useTimelineViewport.getState().setWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view !== null && view.tracks.length > 0]);

  // Draw when anything on the canvas changes, at most once per frame.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !view || width === 0) return;
    const id = requestAnimationFrame(() => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      const ctx = el.getContext("2d");
      if (!ctx) return;
      theme.current ??= readTheme(el);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(ctx, { view, vp, width, height, selected, also, target, names, stills, compounds, ghost, snapAt, range, ...pictures }, theme.current);
    });
    return () => cancelAnimationFrame(id);
  }, [view, vp, width, height, selected, also, target, names, stills, compounds, ghost, snapAt, range, pictures, trackSize]);

  // Theme switches restyle the canvas too.
  useEffect(() => {
    const mo = new MutationObserver(() => {
      theme.current = null;
      useViewport.setState({});
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => mo.disconnect();
  }, []);

  // The playhead moves without React or a canvas redraw. While playing, the
  // view pages along when the playhead reaches the right edge.
  useEffect(() => {
    const place = (t: number, playing: boolean) => {
      const el = playhead.current;
      if (!el) return;
      const { pxPerSec, scroll, set } = useViewport.getState();
      const w = box.current?.clientWidth ?? 0;
      let x = (t - scroll) * pxPerSec;
      if (playing && w > 0 && (x > w - 8 || x < 0)) {
        const next = Math.max(0, t - 16 / pxPerSec);
        set({ pxPerSec, scroll: next });
        x = (t - next) * pxPerSec;
      }
      el.style.transform = `translateX(${x}px)`;
      el.style.visibility = x < -2 || (w > 0 && x > w + 2) ? "hidden" : "visible";
    };
    const s = usePlayback.getState();
    place(s.t, s.playing);
    const off1 = usePlayback.subscribe((s) => place(s.t, s.playing));
    const off2 = useViewport.subscribe(() => place(usePlayback.getState().t, false));
    return () => {
      off1();
      off2();
    };
  }, [width]);

  // Wheel: zoom with Ctrl/Cmd, scroll time with Shift or a sideways swipe.
  // Non-passive so the page itself does not zoom or scroll.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const cur = useViewport.getState();
      const x = e.clientX - el.getBoundingClientRect().left;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        cur.set(zoomAt(cur, Math.exp(-e.deltaY * 0.0025), x));
        return;
      }
      const dx = e.shiftKey ? e.deltaY || e.deltaX : e.deltaX;
      if (dx === 0) return;
      e.preventDefault();
      cur.set({ pxPerSec: cur.pxPerSec, scroll: Math.max(0, cur.scroll + dx / cur.pxPerSec) });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [width > 0]);

  if (!view) return <p className="pool__empty">Loading the engine…</p>;
  /** Media dragged from the pool: where it would land, shown as a line. */
  const dropAt = (e: React.DragEvent): { secs: number; over: string | null } => {
    const r = canvas.current?.getBoundingClientRect();
    if (!r) return { secs: 0, over: null };
    const secs = Math.max(0, toFrame(view, secsAt(vp, e.clientX - r.left)));
    return { secs, over: rowAt(view, e.clientY - r.top)?.track.id ?? null };
  };
  const dragProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(MEDIA_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setSnapAt(dropAt(e).secs);
    },
    onDragLeave: () => setSnapAt(null),
    onDrop: (e: React.DragEvent) => {
      const media = e.dataTransfer.getData(MEDIA_DRAG_TYPE);
      if (!media) return;
      e.preventDefault();
      setSnapAt(null);
      const { secs, over } = dropAt(e);
      dropMedia(view, media, over, secondsToFlicks(secs));
    },
  };
  if (view.tracks.length === 0)
    return (
      <div className="empty-state tl__drop-empty" {...dragProps}>
        <Film size={28} aria-hidden="true" />
        <strong>Your timeline is empty</strong>
        <span>Drag clips here from Media, or double-click a clip to add it at the end. Press T for a title.</span>
      </div>
    );
  const ordered = rows(view);
  const fps = view.fpsNum / view.fpsDen;

  const local = (e: React.PointerEvent | PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const seek = (secs: number) => void player()?.seek(Math.max(0, toFrame(view, secs)));
  // Dragging the playhead and stepping frames also let you hear the spot.
  const scrub = (secs: number) => void player()?.scrub(Math.max(0, toFrame(view, secs)));

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    hideTip();
    if (e.button !== 0 || !view) return;
    const { x, y } = local(e);
    const hit = hitTest(view, vp, x, y);
    e.currentTarget.focus({ preventScroll: true });
    if (hit.kind === "ruler") {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { mode: "scrub" };
      scrub(secsAt(vp, x));
      return;
    }
    const knob = knobUnder(view, vp, x, y, selected);
    if (knob && hit.kind === "clip") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const fade = knob.edge === "in" ? knob.clip.fadeIn : knob.clip.fadeOut;
      fadeDrag.current = { clip: knob.clip, trackId: hit.track.id, edge: knob.edge, secs: flicksToSeconds(fade ?? 0) };
      return;
    }
    if (hit.kind === "lane" || hit.kind === "none" || (hit.kind === "clip" && hit.track.locked)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      boxDrag.current = {
        x0: x,
        y0: y,
        secs: secsAt(vp, x),
        click: hit.kind !== "none",
        add: e.shiftKey || e.ctrlKey || e.metaKey,
        before: useSelection.getState().clips,
        started: false,
        lane: hit.kind === "lane" && !hit.track.locked ? hit.track : undefined,
      };
      setGap(null);
      return;
    }
    if (hit.kind !== "clip") return;
    if (hit.part === "body" && e.altKey) {
      select(hit.clip.id);
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = {
        mode: e.shiftKey ? "slide" : "slip",
        edit: "trim",
        clip: hit.clip,
        track: hit.track,
        grab: secsAt(vp, x) - span(hit.clip).start,
        x0: x,
        y0: y,
        started: false,
      };
      return;
    }
    // Shift or Ctrl+click on a clip's body adds it to the selection (or takes it out).
    if (hit.part === "body" && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      useSelection.getState().toggle(hit.clip.id);
      return;
    }
    // Grabbing one of several selected clips moves them all; otherwise select just this one.
    const group = useSelection.getState().clips;
    if (!(hit.part === "body" && group.length > 1 && group.includes(hit.clip.id))) select(hit.clip.id);
    else useSelection.setState({ clip: hit.clip.id });
    e.currentTarget.setPointerCapture(e.pointerId);
    const c = hit.clip;
    const partner =
      hit.part === "head"
        ? hit.track.clips.find((o) => o.start + o.duration === c.start && o.id !== c.id)
        : hit.part === "tail"
          ? hit.track.clips.find((o) => o.start === c.start + c.duration && o.id !== c.id)
          : undefined;
    const stretchable = !c.title && !c.adjustment && !c.freeze;
    const edit =
      hit.part === "body" ? "trim" : hit.part === "tail" && e.shiftKey && stretchable ? "rate" : e.altKey ? (useMagnetic.getState().on ? "trim" : "ripple") : (e.ctrlKey || e.metaKey) && partner ? "roll" : useMagnetic.getState().on ? "ripple" : "trim";
    drag.current = {
      mode: hit.part === "body" ? "move" : hit.part,
      edit,
      partner: edit === "roll" ? partner : undefined,
      clip: hit.clip,
      track: hit.track,
      grab: secsAt(vp, x) - span(hit.clip).start,
      x0: x,
      y0: y,
      started: false,
    };
  }

  /** Where the dragged clip would land, snapped and checked. */
  function landing(d: Extract<Drag, { started: boolean }>, x: number, y: number): { ghost: Ghost; snap: number | null } {
    const v = view!;
    const s = span(d.clip);
    const media = v.media.find((m) => m.id === d.clip.media);
    const sourceIn = flicksToSeconds(d.clip.sourceIn);
    // Media seconds per timeline second.
    const speed = (d.clip.speed ?? 1000) / 1000;
    const mediaLen = media ? flicksToSeconds(media.duration) : Infinity;
    const targets = liveSnapTargets(() => snapTargets(v, usePlayback.getState().t, d.clip.id));
    const frame = 1 / fps;
    if (d.mode === "slip" || d.mode === "slide") {
      const live = v.tracks.find((t) => t.id === d.track.id) ?? d.track;
      const dx = toFrame(v, (x - d.x0) / vp.pxPerSec);
      if (d.mode === "slip") {
        // Dragging right pulls the picture right, so earlier media shows.
        const range = slipRange(v, d.clip);
        const delta = clamp(-dx, range);
        return { ghost: { clipId: d.clip.id, trackId: live.id, start: s.start, end: s.end, ok: range[0] !== range[1], slip: delta }, snap: null };
      }
      const delta = clamp(dx, slideRange(v, live, d.clip, frame));
      return { ghost: { clipId: d.clip.id, trackId: live.id, start: s.start + delta, end: s.end + delta, ok: true }, snap: null };
    }
    if (d.mode === "move") {
      const len = s.end - s.start;
      let start = toFrame(v, secsAt(vp, x) - d.grab);
      const shift = snapShift([start, start + len], targets, vp.pxPerSec);
      start += shift;
      const group = groupOf(v, d.clip.id);
      if (group.length > 1) {
        // A group keeps its tracks and moves in time together.
        const delta = Math.max(start, s.start - Math.min(...group.map((g) => span(g.clip).start))) - s.start;
        const ok = groupFits(v, group, delta);
        return {
          ghost: { clipId: d.clip.id, trackId: d.track.id, start: s.start + delta, end: s.end + delta, ok },
          snap: null,
        };
      }
      const row = rowAt(v, y);
      const track = row && row.track.kind === d.track.kind ? row.track : d.track;
      // The engine looks the track up again; use its latest clips.
      const live = v.tracks.find((t) => t.id === track.id) ?? track;
      if (useMagnetic.getState().on) {
        // Inserted where it lands (out of any clip there), its old place closed up.
        const others = closedUp(
          live.clips.map((c) => ({ id: c.id, ...span(c) })),
          live.id === d.track.id ? { id: d.clip.id, ...s } : null,
        );
        const at = magneticSlot(others, start);
        return { ghost: { clipId: d.clip.id, trackId: live.id, start: at, end: at + len, ok: true }, snap: null };
      }
      return {
        ghost: { clipId: d.clip.id, trackId: live.id, start, end: start + len, ok: fits(live, d.clip.id, start, start + len) },
        snap: shift !== 0 ? targets.find((t) => Math.abs(t - start) < 1e-9 || Math.abs(t - start - len) < 1e-9) ?? null : null,
      };
    }
    let edge = toFrame(v, secsAt(vp, x));
    const shift = snapShift([edge], targets, vp.pxPerSec);
    edge += shift;
    const live = v.tracks.find((t) => t.id === d.track.id) ?? d.track;
    // A ripple pushes the rest of the track along and a roll only moves the
    // cut, so neither can collide: only the media's own length limits them.
    const free = d.edit !== "trim";
    const p = d.partner;
    const pSpan = p ? span(p) : null;
    const pMedia = p ? v.media.find((m) => m.id === p.media) : undefined;
    const pIn = p ? flicksToSeconds(p.sourceIn) : 0;
    const pSpeed = p ? (p.speed ?? 1000) / 1000 : 1;
    if (d.mode === "head") {
      // A title has no source, so it can grow back to zero.
      let min = d.clip.title || d.clip.adjustment ? 0 : s.start - sourceIn / speed; // the media's first frame
      let max = s.end - frame;
      // Rolling into the clip before: it keeps a frame and cannot run past its media.
      if (pSpan) {
        min = Math.max(min, pSpan.start + frame);
        if (!p!.title && !p!.adjustment && pMedia) max = Math.min(max, pSpan.start + (flicksToSeconds(pMedia.duration) - pIn) / pSpeed);
      }
      const start = Math.min(Math.max(edge, min, 0), max);
      return {
        ghost: { clipId: d.clip.id, trackId: live.id, start, end: s.end, ok: free || fits(live, d.clip.id, start, s.end) },
        snap: shift !== 0 && start === edge ? edge : null,
      };
    }
    if (d.edit === "rate") {
      // The same media plays faster or slower to fill the new length; later clips move with it.
      const [shortest, longest] = stretchLimits((s.end - s.start) * speed);
      const end = Math.min(Math.max(edge, s.start + Math.max(shortest, frame)), s.start + longest);
      return {
        ghost: { clipId: d.clip.id, trackId: live.id, start: s.start, end, ok: true },
        snap: shift !== 0 && end === edge ? edge : null,
      };
    }
    let max = d.clip.title || d.clip.adjustment ? Infinity : s.start + (mediaLen - sourceIn) / speed; // the media's last frame
    let low = s.start + frame;
    // Rolling into the clip after: it keeps a frame and cannot open before its media.
    if (pSpan) {
      max = Math.min(max, pSpan.end - frame);
      if (!p!.title && !p!.adjustment) low = Math.max(low, pSpan.start - pIn / pSpeed);
    }
    const end = Math.max(Math.min(edge, max), low);
    return {
      ghost: { clipId: d.clip.id, trackId: live.id, start: s.start, end, ok: free || fits(live, d.clip.id, s.start, end) },
      snap: shift !== 0 && end === edge ? edge : null,
    };
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!view) return;
    const { x, y } = local(e);
    const f = fadeDrag.current;
    if (f) {
      const s = span(f.clip);
      const other = flicksToSeconds((f.edge === "in" ? f.clip.fadeOut : f.clip.fadeIn) ?? 0);
      f.secs = fadeFromDrag(f.edge, s, other, secsAt(vp, x), fps, vp.pxPerSec);
      setGhost({ clipId: f.clip.id, trackId: f.trackId, start: s.start, end: s.end, ok: true, fade: { edge: f.edge, secs: f.secs }, readout: { text: fadeReadout(f.edge, f.secs, fps), at: f.edge === "in" ? "start" : "end" } });
      return;
    }
    const b = boxDrag.current;
    if (b) {
      if (!b.started && Math.hypot(x - b.x0, y - b.y0) < DRAG_START_PX) return;
      b.started = true;
      const box = { x0: b.x0, y0: b.y0, x1: x, y1: y };
      setMarquee(normBox(box));
      const next = boxSelection(b.before, clipsInBox(view, vp, box), b.add);
      const now = useSelection.getState().clips;
      if (next.length !== now.length || next.some((id, i) => id !== now[i])) useSelection.getState().selectMany(next);
      return;
    }
    const d = drag.current;
    if (!d) {
      // Hover cursor.
      if (knobUnder(view, vp, x, y, selected)) {
        e.currentTarget.style.cursor = "pointer";
        return;
      }
      const hit = hitTest(view, vp, x, y);
      e.currentTarget.style.cursor =
        hit.kind === "ruler" ? "text" : hit.kind === "clip" ? (hit.part === "body" ? "grab" : "ew-resize") : "default";
      if (hit.kind === "clip" && hit.part === "body") {
        if (tipWait.current?.clip !== hit.clip.id) {
          hideTip();
          const lines = clipTip(view, hit.clip, names.get(hit.clip.media));
          tipWait.current = { clip: hit.clip.id, timer: window.setTimeout(() => setTip({ x, y, lines }), 600) };
        }
      } else if (tipWait.current) hideTip();
      return;
    }
    if (d.mode === "scrub") {
      // The playhead sticks to cuts, markers and beats (Shift: anywhere).
      scrub(scrubSnap(secsAt(vp, x), liveSnapTargets(() => snapTargets(view, -Infinity, "")), vp.pxPerSec, e.shiftKey));
      return;
    }
    if (!d.started && Math.hypot(x - d.x0, y - d.y0) < DRAG_START_PX) return;
    d.started = true;
    if (d.mode === "move" || d.mode === "slide") e.currentTarget.style.cursor = "grabbing";
    if (d.mode === "slip") e.currentTarget.style.cursor = "col-resize";
    const l = landing(d, x, y);
    const readout = l.ghost && d.edit !== "roll" ? dragReadout(d.mode, span(d.clip), l.ghost, view.fpsNum, view.fpsDen) : undefined;
    setGhost(l.ghost && readout ? { ...l.ghost, readout } : l.ghost);
    setSnapAt(l.snap);
  }

  function onUp(e: React.PointerEvent<HTMLCanvasElement>) {
    const f = fadeDrag.current;
    if (f) {
      fadeDrag.current = null;
      setGhost(null);
      const c = f.clip;
      const fadeIn = f.edge === "in" ? secondsToFlicks(f.secs) : (c.fadeIn ?? 0);
      const fadeOut = f.edge === "out" ? secondsToFlicks(f.secs) : (c.fadeOut ?? 0);
      if (fadeIn === (c.fadeIn ?? 0) && fadeOut === (c.fadeOut ?? 0)) return;
      try {
        useProject.getState().session?.setClipFades(c.id, fadeIn, fadeOut);
      } catch (err) {
        useProject.setState({ notice: `Could not do that: ${err instanceof Error ? err.message : String(err)}` });
      }
      return;
    }
    const b = boxDrag.current;
    if (b) {
      boxDrag.current = null;
      setMarquee(null);
      if (!b.started && b.click) {
        if (!b.add) select(null);
        if (!b.add && b.lane) setGap(gapAt(b.lane, secondsToFlicks(b.secs)));
        seek(b.secs);
      } else if (b.started) {
        const n = useSelection.getState().clips.length;
        if (n > 0) useProject.setState({ notice: `Selected ${n} clip${n === 1 ? "" : "s"}` });
      }
      return;
    }
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    setSnapAt(null);
    if (!d || d.mode === "scrub" || !d.started || !view) return;
    const { x, y } = local(e);
    const { ghost: g } = landing(d, x, y);
    if (!g.ok) return;
    const session = useProject.getState().session;
    if (!session) return;
    const c = d.clip;
    try {
      if (d.mode === "slip") {
        const delta = secondsToFlicks(g.slip ?? 0);
        if (delta !== 0) session.slipClip(c.id, delta);
        return;
      }
      if (d.mode === "slide") {
        const delta = secondsToFlicks(g.start) - c.start;
        if (delta !== 0) session.slideClip(c.id, delta);
        return;
      }
      if (d.mode === "move") {
        const start = secondsToFlicks(g.start);
        const group = groupOf(view, c.id);
        if (group.length > 1) {
          const delta = start - c.start;
          if (delta !== 0) session.moveClips(group.map((x) => ({ clip: x.clip.id, track: x.track, start: x.clip.start + delta })));
        } else if (useMagnetic.getState().on) {
          if (start !== c.start || g.trackId !== d.track.id) session.magneticMove(c.id, g.trackId, start);
        } else if (start !== c.start || g.trackId !== d.track.id) session.moveClip(c.id, g.trackId, start);
      } else if (d.mode === "head") {
        const delta = secondsToFlicks(g.start) - c.start;
        if (delta === 0) return;
        if (d.edit === "roll" && d.partner) session.rollEdit(d.partner.id, delta);
        else if (d.edit === "ripple") session.rippleTrim(c.id, "head", delta);
        else session.trimClip(c.id, "head", delta);
      } else {
        const delta = secondsToFlicks(g.end) - (c.start + c.duration);
        if (delta === 0) return;
        if (d.edit === "rate") {
          const s = span(c);
          const speed = rateFor((s.end - s.start) * ((c.speed ?? 1000) / 1000), g.end - s.start);
          if (speed !== (c.speed ?? 1000)) {
            session.setClipSpeed(c.id, speed);
            useProject.setState({ notice: `Speed ${speed / 10}% (Shift+drag the end to stretch; Undo to put it back)` });
          }
          return;
        }
        if (d.edit === "roll") session.rollEdit(c.id, delta);
        else if (d.edit === "ripple") session.rippleTrim(c.id, "tail", delta);
        else session.trimClip(c.id, "tail", delta);
      }
    } catch (err) {
      useProject.setState({ notice: `Could not do that: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  const liveGap = gap && !selected && view && gapStillThere(view.tracks, gap) ? gap : null;
  const gapRow = liveGap && view ? rows(view).find((r) => r.track.id === liveGap.track) : undefined;
  const gapBox =
    liveGap && gapRow
      ? (() => {
          const x0 = xOf(vp, flicksToSeconds(liveGap.from));
          const x1 = xOf(vp, flicksToSeconds(liveGap.to));
          return { left: x0, top: gapRow.y, width: Math.max(2, x1 - x0), height: gapRow.h };
        })()
      : null;

  /** Delete on a picked gap: the clips after it on that track move up to close it. */
  function closeGap(g: Gap) {
    const s = useProject.getState().session;
    const track = view?.tracks.find((t) => t.id === g.track);
    if (!s || !track) return;
    try {
      s.moveClips(closeGapPlan(track, g));
      const secs = flicksToSeconds(g.to - g.from);
      useProject.setState({ notice: `Closed a ${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s gap on ${track.name || "the track"}; the clips after it moved up` });
    } catch (err) {
      useProject.setState({ notice: `Could not close the gap: ${err instanceof Error ? err.message : String(err)}` });
    }
    setGap(null);
  }

  function remove(ripple: boolean) {
    const s = useProject.getState().session;
    if (s && !selected && liveGap) {
      closeGap(liveGap);
      return;
    }
    if (!s || !selected) return;
    const all = useSelection.getState().clips;
    ripple = ripple !== useMagnetic.getState().on;
    if (all.length > 1) {
      if (ripple) s.rippleDeleteClips(all);
      else s.deleteClips(all);
    } else if (ripple) s.rippleDelete(selected);
    else s.deleteClip(selected);
    select(null);
  }

  function onKey(e: React.KeyboardEvent) {
    if (!view) return;
    const t = usePlayback.getState().t;
    const cur = useViewport.getState();
    switch (e.key) {
      case "Delete":
      case "Backspace":
        e.preventDefault();
        remove(e.shiftKey);
        return;
      case "ArrowLeft":
      case "ArrowRight": {
        if (e.altKey && !e.ctrlKey && !e.metaKey && selected) {
          // Alt+arrow slips the selected clip a frame; Alt+Shift+arrow slides it.
          e.preventDefault();
          const step = secondsToFlicks(1 / fps) * (e.key === "ArrowLeft" ? -1 : 1);
          const s = useProject.getState().session;
          try {
            if (e.shiftKey) s?.slideClip(selected, step);
            else s?.slipClip(selected, step);
          } catch (err) {
            useProject.setState({ notice: `Could not do that: ${err instanceof Error ? err.message : String(err)}` });
          }
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        const step = e.shiftKey ? 1 : 1 / fps;
        scrub(t + (e.key === "ArrowLeft" ? -step : step));
        return;
      }
      case "Home":
        e.preventDefault();
        seek(0);
        return;
      case "End":
        e.preventDefault();
        seek(timelineEnd(view));
        return;
      case "=":
      case "+":
        e.preventDefault();
        cur.set(zoomAt(cur, 1.5, xOf(cur, t)));
        return;
      case "-":
        e.preventDefault();
        cur.set(zoomAt(cur, 1 / 1.5, xOf(cur, t)));
        return;
      case "\\": {
        // Zoom to fit the whole timeline.
        e.preventDefault();
        const end = Math.max(1, timelineEnd(view));
        cur.set(zoomAt({ pxPerSec: (width - 24) / end, scroll: 0 }, 1, 0));
        return;
      }
    }
  }

  const crumbBase = timelineDepth(view);
  return (
    <div className="tl" aria-label="Timeline" {...dragProps}>
      {view.focus && view.focus.path.length > crumbBase ? (
        <nav className="tl__crumbs" aria-label="Compound clips open">
          <button type="button" onClick={() => closeCompound(crumbBase)} title={crumbBase ? `Back to ${view.focus.path[0]!.name}` : "Back to the main timeline"}>
            {crumbBase ? view.focus.path[0]!.name : "Main timeline"}
          </button>
          {view.focus.path.slice(crumbBase).map((p, j) => {
            const i = j + crumbBase;
            return (
              <span key={p.id}>
                <span aria-hidden="true">›</span>
                {i === view.focus!.path.length - 1 ? (
                  <strong aria-current="location">{p.name}</strong>
                ) : (
                  <button type="button" onClick={() => closeCompound(i + 1)}>
                    {p.name}
                  </button>
                )}
              </span>
            );
          })}
          <span className="tl__crumbs-note">Editing inside a compound clip: changes show everywhere it is used.</span>
          <button type="button" className="tl__crumbs-close" onClick={() => closeCompound()} title="Close this compound clip (Esc)">
            Close
          </button>
        </nav>
      ) : null}
      <div className="tl__heads" style={{ height }}>
        <div className="tl__head tl__head--ruler">
          <button
            type="button"
            className="icon-btn icon-btn--sm tl__add"
            title="Add a video track"
            aria-label="Add a video track"
            onClick={() => {
              const id = useProject.getState().session?.addNextTrack("video");
              if (id) setTarget(id);
            }}
          >
            <SquarePlay size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--sm tl__add"
            title="Add a title at the playhead (T)"
            aria-label="Add a title at the playhead"
            onClick={() => addTitleAtPlayhead()}
          >
            <Type size={15} aria-hidden="true" />
          </button>
          <details className="tl__shapes">
            <summary className="icon-btn icon-btn--sm tl__add" title="Add a shape, lower third, particles, an end screen, a timer or an audio visualiser at the playhead" aria-label="Add a shape at the playhead">
              <Shapes size={15} aria-hidden="true" />
            </summary>
            <div className="tl__shapes-menu" role="menu">
              {SHAPE_MENU.map((m) => (
                <button
                  key={m.kind}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    addShapeAtPlayhead(m.kind);
                  }}
                >
                  {m.label}
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                title={`Thank-you heading, two frames for videos to watch next and a subscribe button, over the last ${END_SCREEN_SECS} s`}
                onClick={(e) => {
                  (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                  addEndScreen();
                }}
              >
                End screen (last {END_SCREEN_SECS} s)
              </button>
              <hr />
              {PARTICLE_MENU.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    addParticlesAtPlayhead(k);
                  }}
                >
                  {PARTICLE_NAMES[k]}
                </button>
              ))}
              <hr />
              {VISUAL_MENU.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    addVisualiserAtPlayhead(k);
                  }}
                >
                  {VISUAL_NAMES[k]} visualiser
                </button>
              ))}
              <hr />
              {TIMER_MENU.map((m) => (
                <button
                  key={m.text}
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    addTimerAtPlayhead(m.text, m.size, m.y);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </details>
          <button
            type="button"
            className="icon-btn icon-btn--sm tl__add"
            title="Add an adjustment layer at the playhead: its grade and effects apply to every track below"
            aria-label="Add an adjustment layer at the playhead"
            onClick={() => addAdjustmentAtPlayhead()}
          >
            <Layers size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--sm tl__add"
            title="Add an audio track"
            aria-label="Add an audio track"
            onClick={() => {
              const id = useProject.getState().session?.addNextTrack("audio");
              if (id) setTarget(id);
            }}
          >
            <Music size={15} aria-hidden="true" />
          </button>
        </div>
        {ordered.map((r) => (
          <div
            key={r.track.id}
            className={`tl__head tl__head--${r.track.kind} tl__track-head`}
            style={{ top: r.y, height: r.h }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ track: r.track.id, x: e.clientX, y: e.clientY });
            }}
          >
            {renaming === r.track.id ? (
              <input
                className="tl__rename"
                aria-label="Track name"
                defaultValue={r.track.name}
                maxLength={60}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
                onBlur={(e) => {
                  const name = e.currentTarget.value.trim();
                  setRenaming(null);
                  if (name && name !== r.track.name) trackEdit((s) => s.renameTrack(r.track.id, name));
                }}
              />
            ) : (
              <button
                type="button"
                className="tl__label"
                aria-pressed={target === r.track.id}
                title={`${r.track.name}. Target track: double-clicked media goes here. Double-click to rename, right-click for more.`}
                onClick={() => setTarget(target === r.track.id ? null : r.track.id)}
                onDoubleClick={() => setRenaming(r.track.id)}
              >
                {r.track.name}
              </button>
            )}
            <span className="tl__switches">
              {r.track.kind === "video" ? (
                <TrackSwitch
                  track={r.track.id}
                  name={r.track.name}
                  flag="hidden"
                  on={!!r.track.hidden}
                  label={r.track.hidden ? "Show picture of" : "Hide picture of"}
                  text={r.track.hidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                />
              ) : null}
              <TrackSwitch
                track={r.track.id}
                name={r.track.name}
                flag="muted"
                on={!!r.track.muted}
                label={r.track.muted ? "Unmute" : "Mute"}
                text={r.track.muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              />
              <TrackSwitch track={r.track.id} name={r.track.name} flag="solo" on={!!r.track.solo} label="Solo" text={<Headphones size={14} aria-hidden="true" />} />
              <TrackSwitch
                track={r.track.id}
                name={r.track.name}
                flag="locked"
                on={!!r.track.locked}
                label={r.track.locked ? "Unlock" : "Lock"}
                text={r.track.locked ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
              />
            </span>
          </div>
        ))}
      </div>
      {menu ? (
        <TrackMenu
          view={view}
          track={menu.track}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onRename={() => {
            setRenaming(menu.track);
            setMenu(null);
          }}
        />
      ) : null}
      {clipMenu ? (
        <ClipMenu
          view={view}
          clip={clipMenu.clip}
          x={clipMenu.x}
          y={clipMenu.y}
          onClose={() => {
            setClipMenu(null);
            canvas.current?.focus();
          }}
          onDelete={remove}
        />
      ) : null}
      <div className="tl__view" ref={box} style={{ height }}>
        <canvas
          ref={canvas}
          className="tl__canvas"
          style={{ width, height }}
          tabIndex={0}
          role="application"
          aria-roledescription="timeline"
          aria-label="Timeline. Arrow keys move the playhead one frame, Shift+arrow one second; Delete removes the selected clip, Shift+Delete closes the gap; plus and minus zoom; backslash fits."
          onPointerDown={onDown}
          onDoubleClick={(e) => {
            const r = canvas.current!.getBoundingClientRect();
            const hit = hitTest(view, vp, e.clientX - r.left, e.clientY - r.top);
            if (hit.kind === "clip" && compounds.has(hit.clip.media)) openCompound(hit.clip.id);
          }}
          onContextMenu={(e) => {
            const r = canvas.current!.getBoundingClientRect();
            const hit = hitTest(view, vp, e.clientX - r.left, e.clientY - r.top);
            if (hit.kind !== "clip") return;
            e.preventDefault();
            // Right-click on a clip outside the selection picks it alone.
            if (!useSelection.getState().clips.includes(hit.clip.id)) select(hit.clip.id);
            setClipMenu({ clip: hit.clip.id, x: e.clientX, y: e.clientY });
          }}
          onPointerMove={onMove}
          onPointerLeave={hideTip}
          onPointerUp={onUp}
          onPointerCancel={() => {
            boxDrag.current = null;
            setMarquee(null);
            drag.current = null;
            fadeDrag.current = null;
            setGhost(null);
            setSnapAt(null);
          }}
          onKeyDown={onKey}
        />
        <div ref={playhead} className="tl__playhead" aria-hidden="true" />
        {tip ? (
          <div className="tl__tip" role="tooltip" style={{ left: Math.max(0, Math.min(tip.x + 14, width - 260)), top: tip.y + 18 }}>
            {tip.lines.map((l, i) => (
              <div key={i} className={i === 0 ? "tl__tip-name" : undefined}>
                {l}
              </div>
            ))}
          </div>
        ) : null}
        {gapBox ? <div className="tl__gap" aria-hidden="true" style={gapBox} /> : null}
        {marquee ? <div className="tl__marquee" aria-hidden="true" style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }} /> : null}
        <ClipList view={view} names={names} selected={selectedAll} onSelect={select} />
      </div>
    </div>
  );
}

/** The clips as buttons for keyboard and screen reader users. */
function ClipList(props: {
  view: ProjectView;
  names: ReadonlyMap<string, string>;
  /** Every selected clip: each one reads as pressed. */
  selected: readonly string[];
  onSelect: (id: string) => void;
}) {
  const { view, names, selected, onSelect } = props;
  return (
    <ul className="sr-only" aria-label="Clips">
      {rows(view).flatMap((r) =>
        r.track.clips.map((c) => {
          const s = span(c);
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={selected.includes(c.id)}
                onClick={() => onSelect(c.id)}
                data-clip={c.id}
              >
                {`${r.track.name}: ${c.name || (c.title ? spokenTitle(c.title) : (names.get(c.media) ?? "clip"))}, ${timecode(s.start, view.fpsNum, view.fpsDen)} to ${timecode(s.end, view.fpsNum, view.fpsDen)}`}
              </button>
            </li>
          );
        }),
      )}
    </ul>
  );
}

/** One mixer switch on a track head (mute, solo or hide); each press is one undo step. */
function TrackSwitch({ track, name, flag, on, label, text }: { track: string; name: string; flag: "muted" | "solo" | "hidden" | "locked"; on: boolean; label: string; text: ReactNode }) {
  return (
    <button
      type="button"
      className={`tl__switch tl__switch--${flag}`}
      aria-pressed={on}
      aria-label={`${label} ${name}`}
      title={`${label} ${name}`}
      onClick={() => {
        const session = useProject.getState().session;
        session?.setTrackFlags(track, { [flag]: !on });
        if (flag === "locked" && !on) {
          // Locked clips cannot stay selected: edits on them would be refused.
          const v = session?.view();
          const ids = new Set(v?.tracks.find((t) => t.id === track)?.clips.map((c) => c.id));
          const sel = useSelection.getState();
          const keep = sel.clips.filter((c) => !ids.has(c));
          if (keep.length !== sel.clips.length) sel.selectMany(keep);
          return;
        }
        if (flag === "locked") return;
        // Sound already scheduled keeps playing; restart so the change is heard now.
        const p = player();
        if (p && p.rate === 1 && flag !== "hidden") {
          p.pause();
          p.play();
        }
      }}
    >
      {text}
    </button>
  );
}

function trackEdit(fn: (s: NonNullable<ReturnType<typeof useProject.getState>["session"]>) => void): void {
  const s = useProject.getState().session;
  if (!s) return;
  try {
    fn(s);
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/**
 * The neighbour a track swaps with to move up or down on screen. Video
 * tracks are drawn last-on-top, audio first-on-top.
 */
export function trackNeighbour(view: ProjectView, trackId: string, dir: "up" | "down"): number | null {
  const i = view.tracks.findIndex((t) => t.id === trackId);
  const t = view.tracks[i];
  if (!t) return null;
  const later = (t.kind === "video") === (dir === "up");
  const step = later ? 1 : -1;
  for (let j = i + step; j >= 0 && j < view.tracks.length; j += step) if (view.tracks[j]!.kind === t.kind) return j;
  return null;
}

function TrackMenu({ view, track, x, y, onClose, onRename }: { view: ProjectView; track: string; x: number; y: number; onClose: () => void; onRename: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, []);
  const t = view.tracks.find((x) => x.id === track);
  if (!t) return null;
  const up = trackNeighbour(view, track, "up");
  const down = trackNeighbour(view, track, "down");
  const act = (fn: Parameters<typeof trackEdit>[0]) => {
    trackEdit(fn);
    onClose();
  };
  return (
    <div ref={ref} className="menu" role="menu" style={{ left: x, top: y }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <button type="button" role="menuitem" onClick={onRename}>
        Rename…
      </button>
      <button type="button" role="menuitem" disabled={up === null} onClick={() => act((s) => s.moveTrack(track, up!))}>
        Move up
      </button>
      <button type="button" role="menuitem" disabled={down === null} onClick={() => act((s) => s.moveTrack(track, down!))}>
        Move down
      </button>
      <button
        type="button"
        role="menuitem"
        title="Copy this track and every clip on it next to it, to try another version without losing this one (one undo step)"
        onClick={() =>
          act((s) => {
            const id = s.duplicateTrack(track);
            useSelection.getState().target(id);
            useProject.setState({ notice: `Duplicated ${t.name} as ${t.name} copy${t.clips.length ? ` with ${t.clips.length} clip${t.clips.length > 1 ? "s" : ""}` : ""}` });
          })
        }
      >
        Duplicate track
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={t.clips.length === 0}
        title="Select every clip on this track, to move, copy or change them together"
        onClick={() => {
          useSelection.getState().selectMany([...t.clips].sort((x, y) => x.start - y.start).map((c) => c.id));
          onClose();
        }}
      >
        Select all clips on this track
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={closeGapsPlan(t).length === 0}
        title="Slide every clip on this track left so they play end to end from the start (one undo step)"
        onClick={() => act((s) => s.moveClips(closeGapsPlan(t)))}
      >
        Close gaps
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu__danger"
        onClick={() => act((s) => s.deleteTrack(track))}
        title={t.clips.length ? `Removes its ${t.clips.length} clip${t.clips.length > 1 ? "s" : ""} too (Ctrl+Z brings them back)` : ""}
      >
        Delete track{t.clips.length ? ` and ${t.clips.length} clip${t.clips.length > 1 ? "s" : ""}` : ""}
      </button>
    </div>
  );
}

/** The selected clips with their tracks, when `clipId` is one of several selected; else just it. */
function groupOf(view: ProjectView, clipId: string): { clip: ClipView; track: string }[] {
  const ids = useSelection.getState().clips;
  const pick = ids.length > 1 && ids.includes(clipId) ? new Set(ids) : new Set([clipId]);
  const out: { clip: ClipView; track: string }[] = [];
  for (const t of view.tracks) for (const c of t.clips) if (pick.has(c.id)) out.push({ clip: c, track: t.id });
  return out;
}

/** Would the group, moved by `delta` seconds, land clear of every clip that stays? */
export function groupFits(view: ProjectView, group: { clip: ClipView; track: string }[], delta: number): boolean {
  const moving = new Set(group.map((g) => g.clip.id));
  const eps = 1e-9;
  return group.every(({ clip, track }) => {
    const s = span(clip);
    const a = s.start + delta;
    const b = s.end + delta;
    if (a < -eps) return false;
    const t = view.tracks.find((x) => x.id === track);
    return !!t && t.clips.every((o) => moving.has(o.id) || b <= span(o).start + eps || a >= span(o).end - eps);
  });
}

/** Put dragged media on the timeline where it was dropped (see dropPlan). */
export function dropMedia(view: ProjectView, media: string, over: string | null, at: number): string | null {
  const session = useProject.getState().session;
  const plan = dropPlan(view, media, over, at);
  if (!session || !plan) return null;
  try {
    const track = plan.track ?? session.addNextTrack(plan.kind);
    const id = session.insertClip(track, media, plan.start, 0, plan.duration);
    useSelection.getState().select(id);
    const name = view.media.find((m) => m.id === media)?.name ?? "clip";
    useProject.setState({ notice: `Added ${name} at ${timecode(flicksToSeconds(plan.start), view.fpsNum, view.fpsDen)}` });
    return id;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** How a title, shape or particles clip is named for screen readers. */
function spokenTitle(t: TitleStyle): string {
  const first = t.text.trim().split("\n")[0];
  if (first) return `title "${first}"`;
  return titleLabel(t).replace(/^\S+\s*/, "").trim() || "empty title";
}
