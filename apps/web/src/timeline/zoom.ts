import { MAX_PX_PER_SEC, MIN_PX_PER_SEC, zoomAt, type Viewport } from "./layout";

/** The zoom slider runs 0..ZOOM_STEPS, evenly in log scale from the widest to the closest zoom. */
export const ZOOM_STEPS = 1000;

const span = Math.log(MAX_PX_PER_SEC / MIN_PX_PER_SEC);

export function sliderOf(pxPerSec: number): number {
  const v = (Math.log(pxPerSec / MIN_PX_PER_SEC) / span) * ZOOM_STEPS;
  return Math.round(Math.max(0, Math.min(ZOOM_STEPS, v)));
}

export function pxPerSecOf(slider: number): number {
  const v = Math.max(0, Math.min(ZOOM_STEPS, slider));
  return MIN_PX_PER_SEC * Math.exp((v / ZOOM_STEPS) * span);
}

/** Where a zoom keeps still: the playhead when it is in view, else the middle. */
export function zoomAnchor(vp: Viewport, playhead: number, width: number): number {
  const x = (playhead - vp.scroll) * vp.pxPerSec;
  return x >= 0 && x <= width ? x : width / 2;
}

/** The view zoomed to `pxPerSec`, keeping the anchor still. */
export function zoomTo(vp: Viewport, pxPerSec: number, anchorX: number): Viewport {
  return zoomAt(vp, pxPerSec / vp.pxPerSec, anchorX);
}

/** The view that shows `start`..`end` seconds across `width` pixels, with a little room either side. */
export function fitSpan(start: number, end: number, width: number): Viewport | null {
  const len = end - start;
  if (!(len > 0) || !(width > 0)) return null;
  const room = len * 0.05;
  const pxPerSec = Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, width / (len + 2 * room)));
  const visible = width / pxPerSec;
  return { pxPerSec, scroll: Math.max(0, start - (visible - len) / 2) };
}
