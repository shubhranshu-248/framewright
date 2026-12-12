import { flicksToSeconds, type ClipView, type ProjectView, type TrackView } from "@framewright/engine-wasm";

/**
 * Limits for slip and slide drags, in timeline seconds, so the ghost can
 * show what the engine will accept before the drop.
 */

const speedOf = (c: ClipView) => (c.speed ?? 1000) / 1000;
const mediaLen = (v: ProjectView, c: ClipView) => {
  const m = v.media.find((x) => x.id === c.media);
  return m ? flicksToSeconds(m.duration) : Infinity;
};

/**
 * How far (timeline seconds, either way) a clip can slip: a positive slip
 * shows later media. Titles cannot slip; a freeze frame can pick any frame.
 */
export function slipRange(v: ProjectView, c: ClipView): [number, number] {
  if (c.title || c.adjustment) return [0, 0];
  const sIn = flicksToSeconds(c.sourceIn);
  const len = mediaLen(v, c);
  if (c.freeze) return [-sIn, Math.max(0, len - sIn - 1e-3)];
  const sp = speedOf(c);
  const used = flicksToSeconds(c.duration) * sp;
  return [-sIn / sp, Math.max(0, (len - sIn - used) / sp)];
}

/** The clips touching `c` on its track: the one ending where it starts, and the one starting where it ends. */
export function neighbours(t: TrackView, c: ClipView): { prev?: ClipView; next?: ClipView } {
  return {
    prev: t.clips.find((o) => o.id !== c.id && o.start + o.duration === c.start),
    next: t.clips.find((o) => o.id !== c.id && o.start === c.start + c.duration),
  };
}

/**
 * How far (timeline seconds, either way) a clip can slide: its neighbours
 * must keep a frame and stay inside their media, it cannot pass zero, and
 * it cannot run into a clip that does not touch it.
 */
export function slideRange(v: ProjectView, t: TrackView, c: ClipView, frame: number): [number, number] {
  const start = flicksToSeconds(c.start);
  const end = start + flicksToSeconds(c.duration);
  const { prev, next } = neighbours(t, c);
  let lo = -start;
  let hi = Infinity;
  for (const o of t.clips) {
    if (o.id === c.id || o.id === prev?.id || o.id === next?.id) continue;
    const os = flicksToSeconds(o.start);
    const oe = os + flicksToSeconds(o.duration);
    if (oe <= start) lo = Math.max(lo, oe - start);
    else if (os >= end) hi = Math.min(hi, os - end);
  }
  if (prev) {
    const pDur = flicksToSeconds(prev.duration);
    lo = Math.max(lo, frame - pDur);
    if (!prev.title && !prev.adjustment && !prev.freeze) {
      const room = mediaLen(v, prev) - flicksToSeconds(prev.sourceIn) - pDur * speedOf(prev);
      hi = Math.min(hi, room / speedOf(prev));
    }
  }
  if (next) {
    const nDur = flicksToSeconds(next.duration);
    hi = Math.min(hi, nDur - frame);
    if (!next.title && !next.adjustment && !next.freeze) lo = Math.max(lo, -flicksToSeconds(next.sourceIn) / speedOf(next));
  }
  return [Math.min(0, lo), Math.max(0, hi)];
}

export const clamp = (x: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, x));
