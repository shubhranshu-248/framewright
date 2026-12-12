/**
 * Animated WebP: each frame is encoded by the browser (canvas to
 * image/webp), and its image chunks are wrapped in the RIFF animation
 * container (VP8X + ANIM + one ANMF per frame). Smaller and sharper than a
 * GIF, with full colour; every current browser plays it.
 */

export interface Chunk {
  id: string;
  data: Uint8Array;
}

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);
const u32 = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

/** The chunks of a still WebP file (after "RIFF size WEBP"). */
export function webpChunks(file: Uint8Array): Chunk[] {
  if (file.length < 12 || ascii(file, 0) !== "RIFF" || ascii(file, 8) !== "WEBP") throw new Error("not a WebP file");
  const out: Chunk[] = [];
  let at = 12;
  while (at + 8 <= file.length) {
    const id = ascii(file, at);
    const size = u32(file, at + 4);
    out.push({ id, data: file.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

/** The chunks that make up one frame's picture: optional alpha, then VP8 or VP8L. */
export function frameImage(file: Uint8Array): { chunks: Chunk[]; alpha: boolean } {
  const chunks = webpChunks(file).filter((c) => c.id === "ALPH" || c.id === "VP8 " || c.id === "VP8L");
  if (!chunks.some((c) => c.id === "VP8 " || c.id === "VP8L")) throw new Error("the WebP frame has no picture");
  // A lossless frame carries alpha itself; it only counts when the encoder said so (VP8L header bit 28).
  const lossless = chunks.find((c) => c.id === "VP8L");
  const alpha = chunks.some((c) => c.id === "ALPH") || (!!lossless && lossless.data.length >= 5 && ((lossless.data[4]! >> 4) & 1) === 1);
  return { chunks, alpha };
}

function chunkBytes(id: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function put24(b: Uint8Array, at: number, v: number): void {
  b[at] = v & 255;
  b[at + 1] = (v >> 8) & 255;
  b[at + 2] = (v >> 16) & 255;
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Builds an animated WebP from still WebP frames, all the canvas size. */
export class WebpAnimWriter {
  private frames: Uint8Array[] = [];
  private alpha = false;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly loops = 0,
  ) {}

  get count(): number {
    return this.frames.length;
  }

  /** Add one encoded still WebP shown for `ms` milliseconds. */
  add(file: Uint8Array, ms: number): void {
    const { chunks, alpha } = frameImage(file);
    this.alpha ||= alpha;
    const head = new Uint8Array(16);
    put24(head, 0, 0); // x / 2
    put24(head, 3, 0); // y / 2
    put24(head, 6, this.width - 1);
    put24(head, 9, this.height - 1);
    put24(head, 12, Math.max(1, Math.min(0xffffff, Math.round(ms))));
    head[15] = 0b10; // replace the canvas, do not blend with the frame before
    this.frames.push(chunkBytes("ANMF", concat([head, ...chunks.map((c) => chunkBytes(c.id, c.data))])));
  }

  finish(): Blob {
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0b10 | (this.alpha ? 0b10000 : 0); // animation, alpha
    put24(vp8x, 4, this.width - 1);
    put24(vp8x, 7, this.height - 1);
    const anim = new Uint8Array(6); // background 0,0,0,0 (BGRA), then loop count
    anim[4] = this.loops & 255;
    anim[5] = (this.loops >> 8) & 255;
    const body = concat([new TextEncoder().encode("WEBP"), chunkBytes("VP8X", vp8x), chunkBytes("ANIM", anim), ...this.frames]);
    const riff = new Uint8Array(8);
    riff.set(new TextEncoder().encode("RIFF"));
    new DataView(riff.buffer).setUint32(4, body.length, true);
    return new Blob([riff, body], { type: "image/webp" });
  }
}

/** Animated WebP size and rate: up to 24 fps and 1280 pixels on the longer side. */
export function webpPlan(fps: number, width: number, height: number): { fps: number; width: number; height: number } {
  const k = Math.min(1, 1280 / Math.max(width, height));
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  return { fps: Math.min(24, fps), width: even(width * k), height: even(height * k) };
}
