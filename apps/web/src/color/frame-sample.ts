import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { makeCanvas } from "../player/canvas";
import { loadPicture } from "../player/pictures";
import { playbackSource } from "../state/media-files";
import { samplesOf, type Rgb } from "./auto-grade";

/** The media time a clip shows at timeline time `t` (clamped into the clip). */
export function sourceTimeOf(c: ClipView, t: number, mediaSecs: number): number {
  const start = flicksToSeconds(c.start);
  const len = flicksToSeconds(c.duration);
  const into = Math.min(Math.max(0, t - start), Math.max(0, len - 1e-3)) * ((c.speed ?? 1000) / 1000);
  const s = flicksToSeconds(c.sourceIn) + into;
  return c.reversed ? Math.max(0, mediaSecs - s) : s;
}

/** A small sample size with the picture's own aspect: the long side 192 px. */
export function sampleSize(w: number, h: number): [number, number] {
  if (!(w > 0 && h > 0)) return [192, 108];
  const k = 192 / Math.max(w, h);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Linear-light pixels of a clip's ungraded frame at timeline time `t` (decoded small), or null. */
export async function clipPixels(view: ProjectView, c: ClipView, t: number): Promise<Rgb[] | null> {
  const m = view.media.find((x) => x.id === c.media);
  if (!m || !m.hasVideo) return null;
  if (m.still) {
    const bmp = await loadPicture(m.fingerprint);
    if (!bmp) return null;
    const k = Math.min(1, 192 / Math.max(bmp.width, bmp.height));
    const c2 = makeCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const ctx = c2.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, c2.width, c2.height);
    return samplesOf(ctx.getImageData(0, 0, c2.width, c2.height).data, 4000, c2.width);
  }
  const src = await playbackSource(m.fingerprint);
  if (!src) return null;
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    // Keep the picture's own shape (a vertical clip in a 16:9 box would add black bars that read as shadows).
    const [w, h] = sampleSize(track.displayWidth, track.displayHeight);
    const sink = new CanvasSink(track, { width: w, height: h, fit: "fill", poolSize: 1 });
    const f = await sink.getCanvas(sourceTimeOf(c, t, flicksToSeconds(m.duration)));
    if (!f) return null;
    const ctx = (f.canvas as HTMLCanvasElement).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    return samplesOf(ctx.getImageData(0, 0, f.canvas.width, f.canvas.height).data, 4000, f.canvas.width);
  } finally {
    input.dispose();
  }
}
