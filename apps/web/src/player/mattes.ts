import type { MatteIndex } from "../ai/matte-protocol";

/**
 * Reading background-removal mattes (8.6) for the viewer and the export:
 * packs in OPFS (mattes/<name>.bin + .json), decoded on demand into a small
 * cache, and laid over a frame's alpha.
 */

/** Which matte frame shows at media time `secs`, or -1 outside the pack. */
export function frameIndex(index: Pick<MatteIndex, "fps" | "from" | "count">, secs: number): number {
  const i = Math.round((secs - index.from) * index.fps);
  return i >= 0 && i < index.count ? i : -1;
}

const indexes = new Map<string, Promise<{ index: MatteIndex; file: File } | null>>();
/** Decoded mattes, newest last; a small LRU. */
const bitmaps = new Map<string, ImageBitmap>();
const pending = new Map<string, Promise<ImageBitmap | null>>();
const KEEP = 90;

async function readPack(pack: string): Promise<{ index: MatteIndex; file: File } | null> {
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("mattes");
    const index = JSON.parse(await (await (await root.getFileHandle(`${pack}.json`)).getFile()).text()) as MatteIndex;
    const file = await (await root.getFileHandle(`${pack}.bin`)).getFile();
    return index.version === 1 ? { index, file } : null;
  } catch {
    return null;
  }
}

export function packOf(pack: string): Promise<{ index: MatteIndex; file: File } | null> {
  let p = indexes.get(pack);
  if (!p) {
    p = readPack(pack);
    indexes.set(pack, p);
  }
  return p;
}

export function forget(pack: string): void {
  indexes.delete(pack);
  known.delete(pack);
  for (const k of [...bitmaps.keys()]) if (k.startsWith(`${pack}#`)) bitmaps.get(k)?.close(), bitmaps.delete(k);
}

/** Drop every matte read so far (after the cache folder is cleared). */
export function forgetAllMattes(): void {
  for (const pack of new Set([...indexes.keys(), ...known.keys()])) forget(pack);
}

/** The matte at media time `secs`, decoding it if needed. */
export async function matteFor(pack: string, secs: number): Promise<ImageBitmap | null> {
  const got = await packOf(pack);
  if (!got) return null;
  const i = frameIndex(got.index, secs);
  if (i < 0) return null;
  const key = `${pack}#${i}`;
  const have = bitmaps.get(key);
  if (have) {
    bitmaps.delete(key);
    bitmaps.set(key, have);
    return have;
  }
  let p = pending.get(key);
  if (!p) {
    const { offsets } = got.index;
    p = createImageBitmap(got.file.slice(offsets[i]!, offsets[i + 1]!, "image/webp"))
      .then((b) => {
        bitmaps.set(key, b);
        while (bitmaps.size > KEEP) {
          const [old, bm] = bitmaps.entries().next().value as [string, ImageBitmap];
          bm.close();
          bitmaps.delete(old);
        }
        return b;
      })
      .catch(() => null)
      .finally(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}

/** Indexes already read, for lookups that cannot wait. */
export const known = new Map<string, MatteIndex>();

/**
 * For live playback, which cannot wait: the matte at `secs` if it is
 * decoded, else the nearest one just before it (a frame or two late beats a
 * flash of background). Reads about a second ahead in the background.
 */
export function matteNow(pack: string, secs: number): ImageBitmap | null {
  const idx = known.get(pack);
  if (!idx) {
    void packOf(pack).then((g) => g && known.set(pack, g.index));
    return null;
  }
  const i = frameIndex(idx, secs);
  if (i < 0) return null;
  for (let k = 0; k <= idx.fps; k++) if (!bitmaps.has(`${pack}#${i + k}`)) void matteFor(pack, (idx.from * idx.fps + i + k) / idx.fps);
  for (let j = i; j >= Math.max(0, i - 3); j--) {
    const b = bitmaps.get(`${pack}#${j}`);
    if (b) return b;
  }
  return null;
}

const scratch = new Map<string, OffscreenCanvas>();

/**
 * The frame with its background taken away: the matte (scaled up smoothly)
 * becomes the alpha of the picture area. `canvas` is fitted "contain" in
 * its frame, so the matte goes where the picture is, and bars go too.
 */
export function cutOut(canvas: HTMLCanvasElement | OffscreenCanvas, matte: ImageBitmap, slot: string): OffscreenCanvas {
  const { width, height } = canvas;
  let out = scratch.get(slot);
  if (!out || out.width !== width || out.height !== height) {
    out = new OffscreenCanvas(width, height);
    scratch.set(slot, out);
  }
  const ctx = out.getContext("2d")!;
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  const s = Math.min(width / matte.width, height / matte.height);
  const w = matte.width * s;
  const h = matte.height * s;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(matte, (width - w) / 2, (height - h) / 2, w, h);
  ctx.globalCompositeOperation = "source-over";
  return out;
}


/** A layer's picture with its background removed when the clip asks for it and the matte is ready (live: no waiting). */
export function cutoutNow<T extends HTMLCanvasElement | OffscreenCanvas>(image: T, pack: string | undefined, secs: number, slot: string): T | OffscreenCanvas {
  if (!pack) return image;
  const m = matteNow(pack, secs);
  return m ? cutOut(image, m, slot) : image;
}

/** As cutoutNow, waiting for the matte (stills and export). */
export async function cutoutExact<T extends HTMLCanvasElement | OffscreenCanvas>(image: T, pack: string | undefined, secs: number, slot: string): Promise<T | OffscreenCanvas> {
  if (!pack) return image;
  const m = await matteFor(pack, secs);
  return m ? cutOut(image, m, slot) : image;
}
