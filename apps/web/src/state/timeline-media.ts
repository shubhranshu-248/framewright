import { create } from "zustand";
import { playbackSource } from "./media-files";

/**
 * Pictures and waveforms drawn on timeline clips (P3-05). Built in the
 * background from the proxy when there is one (fast to decode), one file at
 * a time, and kept for the session; they are cheap to rebuild, so they are
 * not written to disk.
 */
export interface Filmstrip {
  /** Seconds into the file of each frame, ascending. */
  times: number[];
  frames: ImageBitmap[];
  /** Frame width / height. */
  aspect: number;
}

interface TimelineMedia {
  strips: Record<string, Filmstrip>;
  peaks: Record<string, Uint8Array>;
}

export const useTimelineMedia = create<TimelineMedia>(() => ({ strips: {}, peaks: {} }));

/** One frame per this many seconds, capped so long files stay cheap. */
const STRIP_SPACING = 2;
const STRIP_MAX = 90;
const STRIP_HEIGHT = 54;

const started = new Set<string>();
let queue: Promise<void> = Promise.resolve();

/** Ask for the strip and peaks of a file; safe to call on every render. */
export function requestTimelineMedia(fp: string, want: { video: boolean; audio: boolean; durationSecs: number }): void {
  const key = `${fp}|${want.video}|${want.audio}`;
  if (started.has(key)) return;
  started.add(key);
  queue = queue.then(() => build(fp, want)).catch(() => {
    // Offline media: try again when it comes back.
    started.delete(key);
  });
}

async function build(fp: string, want: { video: boolean; audio: boolean; durationSecs: number }): Promise<void> {
  const src = await playbackSource(fp);
  if (!src) throw new Error("offline");
  const lib = await import("@framewright/media-web/src/import");
  if (want.video && !useTimelineMedia.getState().strips[fp]) {
    const count = Math.max(1, Math.min(STRIP_MAX, Math.ceil(want.durationSecs / STRIP_SPACING)));
    const thumbs = await lib.makeThumbnails(src.blob, { count, height: STRIP_HEIGHT, quality: 0.7 });
    const frames = await Promise.all(thumbs.map((t) => createImageBitmap(t.image)));
    if (frames.length > 0) {
      const strip: Filmstrip = { times: thumbs.map((t) => t.time), frames, aspect: frames[0]!.width / frames[0]!.height };
      useTimelineMedia.setState((s) => ({ strips: { ...s.strips, [fp]: strip } }));
    }
  }
  if (want.audio && !useTimelineMedia.getState().peaks[fp]) {
    const peaks = await lib.makePeaks(src.blob);
    if (peaks) useTimelineMedia.setState((s) => ({ peaks: { ...s.peaks, [fp]: peaks } }));
  }
}

/** A file's waveform peaks, building them first if needed; null when it has no readable sound. */
export async function loadPeaks(fp: string, durationSecs: number): Promise<Uint8Array | null> {
  requestTimelineMedia(fp, { video: false, audio: true, durationSecs });
  await queue.catch(() => {});
  return useTimelineMedia.getState().peaks[fp] ?? null;
}

/** The strip frame nearest to `secs` into the file. */
export function frameAt(strip: Filmstrip, secs: number): ImageBitmap | null {
  const { times, frames } = strip;
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < secs) lo = mid + 1;
    else hi = mid;
  }
  const i = lo > 0 && Math.abs(times[lo - 1]! - secs) <= Math.abs(times[lo]! - secs) ? lo - 1 : lo;
  return frames[i] ?? null;
}
