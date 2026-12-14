/**
 * Picture plumbing for the frame interpolator: the model wants sizes that
 * are multiples of 32, so frames are padded by repeating their last row and
 * column, and the answer is cropped back.
 */

/** `n` rounded up to a multiple of `m`. */
export function padUp(n: number, m = 32): number {
  return Math.max(m, Math.ceil(n / m) * m);
}

/**
 * RGBA pixels (`w`×`h`) as planar 0..1 RGB of `W`×`H`, the extra rows and
 * columns copied from the last real ones.
 */
export function toPaddedPlanar(rgba: Uint8ClampedArray, w: number, h: number, W: number, H: number): Float32Array {
  const n = W * H;
  const out = new Float32Array(n * 3);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(y, h - 1);
    for (let x = 0; x < W; x++) {
      const s = (sy * w + Math.min(x, w - 1)) * 4;
      const d = y * W + x;
      out[d] = rgba[s]! / 255;
      out[n + d] = rgba[s + 1]! / 255;
      out[2 * n + d] = rgba[s + 2]! / 255;
    }
  }
  return out;
}

/** The model's planar output (`W`×`H`) back to opaque RGBA, cropped to `w`×`h`. */
export function fromPaddedPlanar(planar: Float32Array, W: number, H: number, w: number, h: number): Uint8ClampedArray {
  const n = W * H;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = y * W + x;
      const d = (y * w + x) * 4;
      out[d] = Math.round(planar[s]! * 255);
      out[d + 1] = Math.round(planar[n + s]! * 255);
      out[d + 2] = Math.round(planar[2 * n + s]! * 255);
      out[d + 3] = 255;
    }
  }
  return out;
}
