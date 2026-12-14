import { markStill } from "./still-images";
import { makeCanvas } from "./canvas";

/**
 * Still pictures drawn straight onto the compositor, like titles, so a
 * logo's transparent areas let the tracks below show through and photos
 * keep their full resolution. Pictures load once per file, in the
 * background; whoever draws gets told when one arrives.
 */

type Loader = (fingerprint: string) => Blob | null;

let loader: Loader = () => null;
const bitmaps = new Map<string, Promise<ImageBitmap | null>>();
const ready = new Map<string, ImageBitmap>();
const listeners = new Set<() => void>();

/** Where pictures come from (the original files picked this session). */
export function setPictureLoader(l: Loader): void {
  loader = l;
}

/** Call `fn` whenever a picture finishes loading. */
export function onPictureLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Load a picture (once); null when its file is not open or not readable. */
export function loadPicture(fp: string): Promise<ImageBitmap | null> {
  let p = bitmaps.get(fp);
  if (!p) {
    const blob = loader(fp);
    p = blob
      ? createImageBitmap(blob).then(
          (b) => {
            ready.set(fp, b);
            for (const fn of listeners) fn();
            return b;
          },
          () => null,
        )
      : Promise.resolve(null);
    // A file that is not open yet may be linked later: try again then.
    if (blob) bitmaps.set(fp, p);
  }
  return p;
}

/** Where a picture of `w`×`h` sits in a `width`×`height` frame: whole, centred, shape kept. */
export function containRect(w: number, h: number, width: number, height: number): [number, number, number, number] {
  const k = Math.min(width / w, height / h);
  const dw = w * k;
  const dh = h * k;
  return [(width - dw) / 2, (height - dh) / 2, dw, dh];
}

const canvases = new Map<string, HTMLCanvasElement>();
const CACHE_MAX = 16;

/** The picture fitted into the frame on a transparent canvas, or null while it loads. */
export function pictureImage(fp: string, width: number, height: number): HTMLCanvasElement | null {
  const bmp = ready.get(fp);
  if (!bmp) {
    void loadPicture(fp);
    return null;
  }
  const key = `${fp}|${width}x${height}`;
  let c = canvases.get(key);
  if (!c) {
    c = makeCanvas(width, height);
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, ...containRect(bmp.width, bmp.height, width, height));
    canvases.set(key, markStill(c));
    if (canvases.size > CACHE_MAX) canvases.delete(canvases.keys().next().value!);
  }
  return c;
}
