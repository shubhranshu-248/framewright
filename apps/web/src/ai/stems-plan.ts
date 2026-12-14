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

/**
 * The window-sum HT-Demucs divides its iSTFT output by: the overlap-add of
 * a squared periodic Hann window (n_fft 4096, hop 1024, 340 frames), centre
 * padding of 2048 trimmed from each end. The exported model builds it in
 * float64, which onnxruntime-web cannot run, so it is computed here and
 * patched in as a constant (see ai/onnx-patch.ts). It depends only on the
 * fixed segment length, never on the audio.
 */
export const ISTFT = { nFft: 4096, hop: 1024, frames: 340, tensor: "/real_istft/Cast_output_0" } as const;

export function istftWindowSum(nFft = ISTFT.nFft, hop = ISTFT.hop, frames = ISTFT.frames): Float32Array {
  const full = new Float64Array(nFft + hop * (frames - 1));
  const w2 = new Float64Array(nFft);
  for (let n = 0; n < nFft; n++) w2[n] = (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / nFft)) ** 2;
  for (let t = 0; t < frames; t++) for (let n = 0; n < nFft; n++) full[t * hop + n] = full[t * hop + n]! + w2[n]!;
  const pad = nFft / 2;
  const out = new Float32Array(full.length - 2 * pad);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(full[i + pad]!, 1e-11);
  return out;
}
