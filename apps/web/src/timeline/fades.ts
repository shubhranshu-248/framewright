import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { rows, span, xOf, type Viewport } from "./layout";

/**
 * Fade handles on the timeline: a small knob at the top of the selected
 * clip, one for the fade-in and one for the fade-out. Drag a knob inward
 * to lengthen the fade, back to the edge to remove it. Pure geometry, so
 * the renderer and the pointer handling agree.
 */

/** Knob size, CSS pixels. */
export const KNOB_PX = 8;
/** The knobs sit in this band at the top of a row. */
export const KNOB_BAND = 12;
/** A knob never sits closer to the clip edge than this, so it stays clear of the trim zone. */
export const KNOB_INSET = 7;
/** Clips narrower than this show no knobs. */
export const KNOB_MIN_CLIP_PX = 40;

export type FadeEdge = "in" | "out";

/** Centre x of a fade knob for a clip box from x0 to x1. */
export function knobX(edge: FadeEdge, x0: number, x1: number, fadePx: number): number {
  const mid = (x0 + x1) / 2;
  return edge === "in" ? Math.min(mid - KNOB_PX / 2, x0 + Math.max(KNOB_INSET, fadePx)) : Math.max(mid + KNOB_PX / 2, x1 - Math.max(KNOB_INSET, fadePx));
}

/** Which knob (if any) is under a point; `yInRow` is measured from the row top. */
export function knobAt(x: number, yInRow: number, x0: number, x1: number, fadeInPx: number, fadeOutPx: number): FadeEdge | null {
  if (x1 - x0 < KNOB_MIN_CLIP_PX || yInRow < 0 || yInRow > KNOB_BAND) return null;
  const reach = KNOB_PX / 2 + 2;
  if (Math.abs(x - knobX("in", x0, x1, fadeInPx)) <= reach) return "in";
  if (Math.abs(x - knobX("out", x0, x1, fadeOutPx)) <= reach) return "out";
  return null;
}

/**
 * The fade length (seconds) for a knob dragged to `at` seconds: whole
 * frames, at least 0, and never past the other fade. A drag within half a
 * knob of the edge removes the fade.
 */
export function fadeFromDrag(edge: FadeEdge, clip: { start: number; end: number }, otherFade: number, at: number, fps: number, pxPerSec: number): number {
  const raw = edge === "in" ? at - clip.start : clip.end - at;
  if (raw * pxPerSec < KNOB_INSET) return 0;
  const room = Math.max(0, clip.end - clip.start - otherFade);
  const frames = Math.round(Math.min(raw, room) * fps);
  return Math.max(0, Math.min(frames / fps, room));
}

/** The readout while dragging: "Fade in 1:12" or "No fade out". */
export function fadeReadout(edge: FadeEdge, secs: number, fps: number): string {
  const name = edge === "in" ? "fade in" : "fade out";
  if (secs <= 0) return `No ${name}`;
  const frames = Math.round(secs * fps);
  const whole = Math.floor(frames / Math.round(fps));
  const rest = frames - whole * Math.round(fps);
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${whole}:${String(rest).padStart(2, "0")}`;
}

/** The fade knob of clip `clipId` under a point on the timeline canvas, if any. */
export function knobUnder(view: ProjectView, vp: Viewport, x: number, y: number, clipId: string | null): { clip: ClipView; edge: FadeEdge } | null {
  if (!clipId) return null;
  for (const row of rows(view)) {
    if (row.track.locked) continue;
    const clip = row.track.clips.find((c) => c.id === clipId);
    if (!clip) continue;
    const s = span(clip);
    const edge = knobAt(x, y - row.y, xOf(vp, s.start), xOf(vp, s.end), flicksToSeconds(clip.fadeIn ?? 0) * vp.pxPerSec, flicksToSeconds(clip.fadeOut ?? 0) * vp.pxPerSec);
    return edge ? { clip, edge } : null;
  }
  return null;
}
