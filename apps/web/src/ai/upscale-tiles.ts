/**
 * Tiling for the upscaler: a big picture goes through the model in squares
 * so memory stays bounded, each square read with a margin so its edges see
 * their neighbours, and only the inside written back (no seams).
 */

export interface Tile {
  /** The part this tile writes, in input pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The part it reads (the write area plus margin, clipped to the picture). */
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

export function tilesFor(width: number, height: number, size = 256, margin = 16): Tile[] {
  const out: Tile[] = [];
  if (width <= 0 || height <= 0) return out;
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      const w = Math.min(size, width - x);
      const h = Math.min(size, height - y);
      const rx = Math.max(0, x - margin);
      const ry = Math.max(0, y - margin);
      const rw = Math.min(width, x + w + margin) - rx;
      const rh = Math.min(height, y + h + margin) - ry;
      out.push({ x, y, w, h, rx, ry, rw, rh });
    }
  }
  return out;
}

/**
 * Whether a picture of `w`×`h` would be stretched by more than a quarter to
 * fill a `width`×`height` frame (fitted whole); below that the upscaler adds
 * little and costs a lot.
 */
export function needsUpscale(w: number, h: number, width: number, height: number): boolean {
  if (w <= 0 || h <= 0) return false;
  return Math.min(width / w, height / h) > 1.25;
}

/** RGBA bytes of a `w`×`h` area to planar RGB floats 0..1, as the model reads them. */
export function toPlanar(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const n = w * h;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4]! / 255;
    out[n + i] = rgba[i * 4 + 1]! / 255;
    out[2 * n + i] = rgba[i * 4 + 2]! / 255;
  }
  return out;
}

/**
 * Write the model's planar output for one tile (read area `rw`×`rh`, scaled
 * by `k`) into `dest` (RGBA, `destW` wide, in output pixels), keeping only
 * the tile's own area. Alpha comes from `alpha` (the input's, upscaled by
 * nearest) or is opaque.
 */
export function writeTile(dest: Uint8ClampedArray, destW: number, t: Tile, planar: Float32Array, k: number, alpha?: (x: number, y: number) => number): void {
  const ow = t.rw * k;
  const oh = t.rh * k;
  const n = ow * oh;
  const ox = (t.x - t.rx) * k;
  const oy = (t.y - t.ry) * k;
  const to8 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));
  for (let y = 0; y < t.h * k; y++) {
    const sy = oy + y;
    if (sy >= oh) break;
    for (let x = 0; x < t.w * k; x++) {
      const sx = ox + x;
      if (sx >= ow) break;
      const s = sy * ow + sx;
      const dx = t.x * k + x;
      const dy = t.y * k + y;
      const d = (dy * destW + dx) * 4;
      dest[d] = to8(planar[s]!);
      dest[d + 1] = to8(planar[n + s]!);
      dest[d + 2] = to8(planar[2 * n + s]!);
      dest[d + 3] = alpha ? alpha(dx, dy) : 255;
    }
  }
}
