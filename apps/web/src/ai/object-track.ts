/**
 * Following a picked object through a clip (click-to-select cutout): the
 * click becomes a point prompt for Segment Anything on the frame it was
 * made on, and each next frame is prompted with a point inside the mask
 * found on the frame before. These helpers are the plain-number parts.
 */

/**
 * Where a point on the clip's picture as placed in the frame (fit inside,
 * centred) lands on the media picture, both 0..1. `frameAspect` and
 * `mediaAspect` are width over height.
 */
export function mediaPoint(x: number, y: number, frameAspect: number, mediaAspect: number): { x: number; y: number } {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  if (mediaAspect >= frameAspect) {
    // Bars above and below.
    const h = frameAspect / mediaAspect;
    return { x: clamp(x), y: clamp((y - (1 - h) / 2) / h) };
  }
  const w = mediaAspect / frameAspect;
  return { x: clamp((x - (1 - w) / 2) / w), y: clamp(y) };
}

/** Which of SAM's candidate masks to keep: the one it scores best. */
export function bestMask(scores: ArrayLike<number>): number {
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[best]!) best = i;
  return best;
}

/** Masks smaller than this share of the frame count as the object being lost. */
export const MIN_AREA = 0.0005;

/**
 * The point to prompt the next frame with: the middle of the mask, moved
 * onto the mask when the middle falls outside it (a ring, a bent arm).
 * Null when the mask is too small to trust, so the caller keeps the last point.
 */
export function insidePoint(mask: ArrayLike<number>, w: number, h: number): { x: number; y: number } | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        n++;
        sx += x;
        sy += y;
      }
    }
  }
  if (n < Math.max(1, MIN_AREA * w * h)) return null;
  const cx = sx / n;
  const cy = sy / n;
  const at = (x: number, y: number) => mask[Math.round(y) * w + Math.round(x)];
  if (at(cx, cy)) return { x: (cx + 0.5) / w, y: (cy + 0.5) / h };
  // Nearest mask pixel to the middle, on a coarse grid first.
  const step = Math.max(1, Math.floor(Math.min(w, h) / 64));
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (!mask[y * w + x]) continue;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = [x, y];
      }
    }
  }
  return best ? { x: (best[0] + 0.5) / w, y: (best[1] + 0.5) / h } : null;
}

/** Frame indices in the order to work them: from the picked frame to the end, then back to the start. */
export function walkOrder(count: number, picked: number): number[] {
  const p = Math.min(count - 1, Math.max(0, picked));
  const out: number[] = [];
  for (let i = p; i < count; i++) out.push(i);
  for (let i = p - 1; i >= 0; i--) out.push(i);
  return out;
}
