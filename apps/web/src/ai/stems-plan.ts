/**
 * Long sound goes through the separation model in fixed segments that
 * overlap by a quarter; each segment's output is weighted by a window that
 * fades in and out over the overlap, and the sum is divided by the summed
 * weights (as the reference Demucs inference does), so there are no seams.
 */

/** Where each segment starts, for `total` samples in segments of `seg` overlapping by `overlap`. */
export function segmentStarts(total: number, seg: number, overlap = Math.floor(seg / 4)): number[] {
  const stride = seg - overlap;
  const n = Math.max(1, Math.ceil(total / stride));
  return Array.from({ length: n }, (_, i) => i * stride).filter((s, i) => i === 0 || s < total);
}

/** Ones, with linear fades over `overlap` samples at both ends. */
export function fadeWindow(seg: number, overlap = Math.floor(seg / 4)): Float32Array {
  const w = new Float32Array(seg).fill(1);
  for (let i = 0; i < overlap; i++) {
    const v = (i + 1) / (overlap + 1);
    w[i] = v;
    w[seg - 1 - i] = v;
  }
  return w;
}

/** Copy `src[start .. start+seg)` into a zero-padded segment. */
export function segmentOf(src: Float32Array, start: number, seg: number): Float32Array {
  const out = new Float32Array(seg);
  out.set(src.subarray(start, Math.min(src.length, start + seg)));
  return out;
}

/** Add `part` (one segment's output) at `start`, weighted by `win`, into `acc` and `weight`. */
export function addWeighted(acc: Float32Array, weight: Float32Array, part: Float32Array, start: number, win: Float32Array): void {
  const n = Math.min(part.length, acc.length - start);
  for (let i = 0; i < n; i++) {
    acc[start + i] = acc[start + i]! + part[i]! * win[i]!;
    weight[start + i] = weight[start + i]! + win[i]!;
  }
}

/** Divide the summed output by the summed weights, in place. */
export function normaliseBy(acc: Float32Array, weight: Float32Array): void {
  for (let i = 0; i < acc.length; i++) acc[i] = acc[i]! / Math.max(weight[i]!, 1e-8);
}
