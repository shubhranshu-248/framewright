import { flicksToSeconds, type ClipView, type ProjectView, type TrackView } from "@framewright/engine-wasm";

/**
 * Timeline geometry (P3-04). Pure functions shared by the canvas renderer
 * and the pointer handling, so both always agree on where things are.
 * Times are seconds here; the engine's flicks are converted at the edges.
 */
export const RULER_H = 24;
/** Track row height in CSS pixels; set from the Track size setting (see state/track-size.ts). */
export let ROW_H = 40;
/** Row heights to pick from: small fits many tracks, large shows pictures and waveforms better. */
export const ROW_SIZES = { small: 28, medium: 40, large: 64, huge: 96 } as const;
export type RowSize = keyof typeof ROW_SIZES;

export function setRowHeight(h: number): void {
  ROW_H = Math.max(20, Math.min(160, Math.round(h)));
}
export const ROW_GAP = 2;
/** Grab zone for trimming, in CSS pixels inside each clip edge. */
export const EDGE_PX = 6;
/** Pull distance for snapping, in CSS pixels. */
export const SNAP_PX = 8;
export const MIN_PX_PER_SEC = 2;
export const MAX_PX_PER_SEC = 2400;

export interface Viewport {
  /** Zoom: CSS pixels per second. */
  pxPerSec: number;
  /** Seconds at the left edge of the lanes. */
  scroll: number;
}

export interface Row {
  track: TrackView;
  y: number;
  h: number;
}

/**
 * Editors stack video upward and audio downward: the highest video track
 * sits on top (it is also the top layer in the picture), audio tracks
 * follow in order under the video.
 */
export function rows(view: ProjectView): Row[] {
  const video = view.tracks.filter((t) => t.kind === "video").reverse();
  const audio = view.tracks.filter((t) => t.kind === "audio");
  return [...video, ...audio].map((track, i) => ({ track, y: RULER_H + i * (ROW_H + ROW_GAP), h: ROW_H }));
}

export function contentHeight(view: ProjectView): number {
  const n = view.tracks.length;
  return RULER_H + n * ROW_H + Math.max(0, n - 1) * ROW_GAP;
}

export const xOf = (vp: Viewport, secs: number): number => (secs - vp.scroll) * vp.pxPerSec;
export const secsAt = (vp: Viewport, x: number): number => vp.scroll + x / vp.pxPerSec;

export interface ClipSpan {
  start: number;
  end: number;
}

export function span(c: ClipView): ClipSpan {
  const start = flicksToSeconds(c.start);
  return { start, end: start + flicksToSeconds(c.duration) };
}

export type Hit =
  | { kind: "ruler" }
  | { kind: "clip"; clip: ClipView; track: TrackView; part: "body" | "head" | "tail" }
  | { kind: "lane"; track: TrackView }
  | { kind: "none" };

export function hitTest(view: ProjectView, vp: Viewport, x: number, y: number): Hit {
  if (y < RULER_H) return { kind: "ruler" };
  const row = rows(view).find((r) => y >= r.y && y < r.y + r.h);
  if (!row) return { kind: "none" };
  const t = secsAt(vp, x);
  for (const clip of row.track.clips) {
    const s = span(clip);
    if (t < s.start || t >= s.end) continue;
    const x0 = xOf(vp, s.start);
    const x1 = xOf(vp, s.end);
    // Short clips keep a body to grab: edges take at most a third each.
    const edge = Math.min(EDGE_PX, (x1 - x0) / 3);
    const part = x - x0 < edge ? "head" : x1 - x < edge ? "tail" : "body";
    return { kind: "clip", clip, track: row.track, part };
  }
  return { kind: "lane", track: row.track };
}

/** The row under a y position, for dragging a clip to another track. */
export function rowAt(view: ProjectView, y: number): Row | null {
  const all = rows(view);
  if (all.length === 0) return null;
  const i = Math.floor((y - RULER_H) / (ROW_H + ROW_GAP));
  return all[Math.max(0, Math.min(all.length - 1, i))]!;
}

/**
 * Times a moving edge sticks to: the start, the playhead, the beats, the
 * markers, and every clip edge except those of the clip being edited.
 */
export function snapTargets(view: ProjectView, playhead: number, except: string): number[] {
  const out = [0, playhead, ...(view.beats ?? []).map((b) => flicksToSeconds(b)), ...(view.markers ?? []).map((m) => flicksToSeconds(m.at))];
  for (const t of view.tracks) {
    for (const c of t.clips) {
      if (c.id === except) continue;
      const s = span(c);
      out.push(s.start, s.end);
    }
  }
  return out;
}

/**
 * Snap one or more candidate edges (seconds) to the nearest target within
 * SNAP_PX. Returns the shift to apply, 0 when nothing is close.
 */
export function snapShift(edges: readonly number[], targets: readonly number[], pxPerSec: number): number {
  const reach = SNAP_PX / pxPerSec;
  let best = 0;
  let bestDist = Infinity;
  for (const e of edges) {
    for (const t of targets) {
      const d = Math.abs(t - e);
      if (d <= reach && d < bestDist) {
        bestDist = d;
        best = t - e;
      }
    }
  }
  return best;
}

/** Same rule as the engine: no two clips on a track overlap. */
export function fits(track: TrackView, except: string, start: number, end: number): boolean {
  if (start < 0) return false;
  const eps = 1e-9;
  return track.clips.every((c) => {
    if (c.id === except) return true;
    const s = span(c);
    return end <= s.start + eps || start >= s.end - eps;
  });
}

/** Round seconds to the nearest frame boundary of the project. */
export function toFrame(view: ProjectView, secs: number): number {
  const fps = view.fpsNum / view.fpsDen;
  return Math.round(secs * fps) / fps;
}

/**
 * Ruler step in seconds: the smallest "nice" step whose labels are at least
 * `minPx` apart at this zoom, from single frames up to minutes.
 */
export function rulerStep(view: ProjectView, pxPerSec: number, minPx = 80): number {
  const frame = view.fpsDen / view.fpsNum;
  const steps = [frame, frame * 2, frame * 5, frame * 10, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  return steps.find((s) => s * pxPerSec >= minPx) ?? 3600;
}

/** Zoom around an anchor x so the time under the cursor stays put. */
export function zoomAt(vp: Viewport, factor: number, anchorX: number): Viewport {
  const pxPerSec = Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, vp.pxPerSec * factor));
  const t = secsAt(vp, anchorX);
  return { pxPerSec, scroll: Math.max(0, t - anchorX / pxPerSec) };
}

/**
 * Where a playhead dragged along the ruler lands: on the nearest cut,
 * marker or beat within the snap reach, else where the pointer is. `targets`
 * are the snap times (none with snapping off); `free` (Shift held) skips
 * snapping.
 */
export function scrubSnap(t: number, targets: readonly number[], pxPerSec: number, free = false): number {
  if (free) return Math.max(0, t);
  return Math.max(0, t + snapShift([t], targets, pxPerSec));
}
