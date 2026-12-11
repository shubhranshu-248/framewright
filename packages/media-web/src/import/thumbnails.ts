/**
 * Media import, step 3: small pictures for the media pool and the timeline.
 *
 * Frames are decoded at evenly spaced times and scaled on the GPU canvas
 * path (Mediabunny CanvasSink), then encoded as JPEG. Only a few frames
 * are open at a time, so a 4K hour-long file costs the same as a short one.
 */

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";

export interface ThumbnailOptions {
  /** How many pictures across the clip. Default 1 (a poster). */
  count?: number;
  /** Picture height in pixels; width follows the aspect ratio. Default 90. */
  height?: number;
  /** JPEG quality 0..1. Default 0.75. */
  quality?: number;
}

export interface Thumbnail {
  /** Seconds into the file. */
  time: number;
  image: Blob;
}

/** Times to sample: the middle of `count` equal slices of the clip. */
export function thumbnailTimes(durationSecs: number, count: number): number[] {
  if (!(durationSecs > 0) || count < 1) return [];
  const step = durationSecs / count;
  return Array.from({ length: count }, (_, i) => (i + 0.5) * step);
}

export async function makeThumbnails(file: Blob, opts: ThumbnailOptions = {}): Promise<Thumbnail[]> {
  const count = opts.count ?? 1;
  const height = opts.height ?? 90;
  const quality = opts.quality ?? 0.75;
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return [];
    const times = thumbnailTimes(await track.computeDuration(), count);
    const sink = new CanvasSink(track, { height, poolSize: 2 });
    const out: Thumbnail[] = [];
    let i = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      const time = times[i++] ?? 0;
      if (!wrapped) continue;
      out.push({ time, image: await toJpeg(wrapped.canvas, quality) });
    }
    return out;
  } finally {
    input.dispose();
  }
}

function toJpeg(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("could not encode thumbnail"))), "image/jpeg", quality),
  );
}
