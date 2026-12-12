/**
 * Animated GIF writer (8.11): each frame gets its own 256-colour palette by
 * median cut, so colour stays faithful as shots change; pixels are coded
 * with GIF's variable-width LZW. Frames are written as they come, so a long
 * GIF never holds more than one frame in memory.
 */

/** Median cut: up to `max` colours (packed 0xRRGGBB) that represent `rgba`. */
export function palette(rgba: Uint8ClampedArray, max = 256, step = 4): number[] {
  const px: number[] = [];
  for (let i = 0; i < rgba.length; i += 4 * step) px.push((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!);
  if (!px.length) return [0];
  const boxes: number[][] = [px];
  const range = (b: number[], shift: number) => {
    let lo = 255;
    let hi = 0;
    for (const c of b) {
      const v = (c >> shift) & 255;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return hi - lo;
  };
  while (boxes.length < max) {
    // Split the box with the widest spread of any channel.
    let bi = -1;
    let best = 0;
    let bestShift = 16;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (const shift of [16, 8, 0]) {
        const r = range(b, shift);
        if (r > best) {
          best = r;
          bi = i;
          bestShift = shift;
        }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi]!.sort((x, y) => ((x >> bestShift) & 255) - ((y >> bestShift) & 255));
    const mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    for (const c of b) {
      r += (c >> 16) & 255;
      g += (c >> 8) & 255;
      bl += c & 255;
    }
    const n = b.length;
    return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n);
  });
}

/** Palette index of each pixel (nearest colour; a 15-bit cache keeps it fast). */
export function indexPixels(rgba: Uint8ClampedArray, pal: readonly number[]): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  const cache = new Int16Array(32768).fill(-1);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = cache[key]!;
    if (idx < 0) {
      let best = Infinity;
      idx = 0;
      for (let k = 0; k < pal.length; k++) {
        const c = pal[k]!;
        const dr = ((c >> 16) & 255) - r;
        const dg = ((c >> 8) & 255) - g;
        const db = (c & 255) - b;
        const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
        if (d < best) {
          best = d;
          idx = k;
        }
      }
      cache[key] = idx;
    }
    out[p] = idx;
  }
  return out;
}

/** GIF LZW data for `indices` at `minCode` bits (sub-blocks not added). */
export function lzw(indices: Uint8Array, minCode: number): Uint8Array {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  let size = minCode + 1;
  const put = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      bytes.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  let dict = new Map<number, number>();
  let next = eoi + 1;
  put(clear);
  if (indices.length === 0) {
    put(eoi);
    if (bits > 0) bytes.push(acc & 255);
    return Uint8Array.from(bytes);
  }
  let prefix = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    put(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      // Codes grow a bit once the next code no longer fits.
      if (next > 1 << size && size < 12) size++;
    } else {
      put(clear);
      dict = new Map();
      next = eoi + 1;
      size = minCode + 1;
    }
    prefix = k;
  }
  put(prefix);
  put(eoi);
  if (bits > 0) bytes.push(acc & 255);
  return Uint8Array.from(bytes);
}

/** Builds a looping animated GIF frame by frame. */
export class GifWriter {
  private readonly parts: Uint8Array[] = [];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    const head = [...ascii("GIF89a"), ...u16(width), ...u16(height), 0x70, 0, 0];
    // Loop forever (NETSCAPE2.0 application extension).
    const loop = [0x21, 0xff, 11, ...ascii("NETSCAPE2.0"), 3, 1, 0, 0, 0];
    this.parts.push(Uint8Array.from([...head, ...loop]));
  }

  /** Add a frame of RGBA pixels shown for `delayCs` hundredths of a second. */
  add(rgba: Uint8ClampedArray, delayCs: number): void {
    const pal = palette(rgba);
    const indices = indexPixels(rgba, pal);
    const gce = [0x21, 0xf9, 4, 0, ...u16(Math.max(2, Math.round(delayCs))), 0, 0];
    const desc = [0x2c, 0, 0, 0, 0, ...u16(this.width), ...u16(this.height), 0x80 | 7];
    const table = new Uint8Array(256 * 3);
    pal.forEach((c, i) => table.set([(c >> 16) & 255, (c >> 8) & 255, c & 255], i * 3));
    const data = lzw(indices, 8);
    const blocks: number[] = [8];
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      blocks.push(n);
      for (let j = 0; j < n; j++) blocks.push(data[i + j]!);
    }
    blocks.push(0);
    this.parts.push(Uint8Array.from([...gce, ...desc]), table, Uint8Array.from(blocks));
  }

  finish(): Blob {
    this.parts.push(Uint8Array.of(0x3b));
    return new Blob(this.parts as BlobPart[], { type: "image/gif" });
  }
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function u16(v: number): number[] {
  return [v & 255, (v >> 8) & 255];
}

/** GIF frame rate and size: at most 15 fps and 960 pixels on the longer side, both sides even. */
export function gifPlan(fps: number, width: number, height: number): { fps: number; width: number; height: number } {
  const k = Math.min(1, 960 / Math.max(width, height));
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  return { fps: Math.min(15, fps), width: even(width * k), height: even(height * k) };
}
