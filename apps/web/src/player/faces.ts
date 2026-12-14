import type { FaceTrack } from "../ai/faces-protocol";

/**
 * Face blur (8.6) in the viewer and the export: the faces found for a
 * media file (faces/<name>.json in OPFS) are blurred in each frame. Each
 * frame blurs the faces of the samples around it too, so a face moving
 * between samples or missed for a moment stays covered.
 */

const tracks = new Map<string, Promise<FaceTrack | null>>();
/** Tracks already read, for lookups that cannot wait. */
export const knownFaces = new Map<string, FaceTrack>();

async function readTrack(name: string): Promise<FaceTrack | null> {
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("faces");
    const t = JSON.parse(await (await (await root.getFileHandle(`${name}.json`)).getFile()).text()) as FaceTrack;
    if (t.version !== 1) return null;
    knownFaces.set(name, t);
    return t;
  } catch {
    return null;
  }
}

export function faceTrack(name: string): Promise<FaceTrack | null> {
  let p = tracks.get(name);
  if (!p) {
    p = readTrack(name);
    tracks.set(name, p);
  }
  return p;
}

/** Drop every face track read so far (after the cache folder is cleared). */
export function forgetAllFaces(): void {
  tracks.clear();
  knownFaces.clear();
}

export function forgetFaces(name: string): void {
  tracks.delete(name);
  knownFaces.delete(name);
}

/** How many samples either side also count, so movement and brief misses stay covered. */
const SPREAD = 2;

/** Face boxes ([x, y, w, h] picture fractions) to blur at media time `secs`. */
export function facesAt(t: Pick<FaceTrack, "fps" | "from" | "frames">, secs: number): [number, number, number, number][] {
  const i = Math.round((secs - t.from) * t.fps);
  const out: [number, number, number, number][] = [];
  for (let k = Math.max(0, i - SPREAD); k <= Math.min(t.frames.length - 1, i + SPREAD); k++) {
    const f = t.frames[k]!;
    for (let j = 0; j + 3 < f.length; j += 4) out.push([f[j]!, f[j + 1]!, f[j + 2]!, f[j + 3]!]);
  }
  return out;
}

const scratch = new Map<string, OffscreenCanvas>();
let pixel: OffscreenCanvas | null = null;

function pixelScratch(w: number, h: number): OffscreenCanvas {
  if (!pixel || pixel.width !== w || pixel.height !== h) pixel = new OffscreenCanvas(w, h);
  return pixel;
}

/** What to hide faces with: the faces file, the strength 1..100 and the look ("" blur, "pixelate", "bar"). */
export interface FaceHide {
  name: string;
  amount: number;
  style?: FaceStyle | "";
}

export type FaceStyle = "pixelate" | "bar";

/**
 * Blocks across a face when pixelating: few and big at full strength (8),
 * more and smaller when gentle (24), so a face is never readable.
 */
export function pixelBlocks(amount: number): number {
  return Math.round(24 - (16 * Math.min(100, Math.max(1, amount))) / 100);
}

/**
 * The frame with every face blurred: an ellipse a little bigger than the
 * face, blurred in proportion to its size (`amount` 1..100). The picture is
 * fitted "contain" in the canvas, as the frames are decoded.
 */
export function blurFaces(canvas: HTMLCanvasElement | OffscreenCanvas, boxes: readonly [number, number, number, number][], aspect: number, amount: number, slot: string, style: FaceStyle | "" = ""): HTMLCanvasElement | OffscreenCanvas {
  if (!boxes.length || amount <= 0) return canvas;
  const { width, height } = canvas;
  let out = scratch.get(slot);
  if (!out || out.width !== width || out.height !== height) {
    out = new OffscreenCanvas(width, height);
    scratch.set(slot, out);
  }
  const ctx = out.getContext("2d")!;
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  const pw = Math.min(width, height * aspect);
  const ph = pw / aspect;
  const ox = (width - pw) / 2;
  const oy = (height - ph) / 2;
  for (const [x, y, w, h] of boxes) {
    const cx = ox + (x + w / 2) * pw;
    const cy = oy + (y + h / 2) * ph;
    const rx = (w * pw * 1.3) / 2;
    const ry = (h * ph * 1.4) / 2;
    const r = Math.max(4, Math.min(rx, ry) * (0.08 + (0.32 * amount) / 100));
    if (style === "bar") {
      // A solid box over the whole face, like a news report.
      ctx.fillStyle = "#000";
      ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      continue;
    }
    if (style === "pixelate") {
      // Shrink the face's box to a few blocks, then draw it back unsmoothed.
      const bw = rx * 2;
      const bh = ry * 2;
      const n = pixelBlocks(amount);
      const sw = Math.max(1, Math.round((n * bw) / Math.max(bw, bh)));
      const sh = Math.max(1, Math.round((n * bh) / Math.max(bw, bh)));
      const tiny = pixelScratch(sw, sh);
      const tctx = tiny.getContext("2d")!;
      tctx.imageSmoothingEnabled = true;
      tctx.clearRect(0, 0, sw, sh);
      tctx.drawImage(canvas, cx - rx, cy - ry, bw, bh, 0, 0, sw, sh);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, sw, sh, cx - rx, cy - ry, bw, bh);
      ctx.restore();
      continue;
    }
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.filter = `blur(${r.toFixed(1)}px)`;
    // Blur from the original, so overlapping faces are not blurred twice.
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
  }
  return out;
}

/** Live playback: hide faces with the track if it is already read (it is tiny and read on first sight). */
export function facesNow(canvas: HTMLCanvasElement | OffscreenCanvas, faces: FaceHide | undefined, secs: number, slot: string): HTMLCanvasElement | OffscreenCanvas {
  if (!faces || faces.amount <= 0) return canvas;
  const t = knownFaces.get(faces.name);
  if (!t) {
    void faceTrack(faces.name);
    return canvas;
  }
  return blurFaces(canvas, facesAt(t, secs), t.aspect, faces.amount, slot, faces.style ?? "");
}

export async function facesExact(canvas: HTMLCanvasElement | OffscreenCanvas, faces: FaceHide | undefined, secs: number, slot: string): Promise<HTMLCanvasElement | OffscreenCanvas> {
  if (!faces || faces.amount <= 0) return canvas;
  const t = await faceTrack(faces.name);
  return t ? blurFaces(canvas, facesAt(t, secs), t.aspect, faces.amount, slot, faces.style ?? "") : canvas;
}
