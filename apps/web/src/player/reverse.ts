/**
 * Reversed clips. A reversed clip's source times count from the end of its
 * media ("virtual" time: 0 is the media's last moment), so every edit and
 * timing rule works as it does forwards. Only decoding needs to know: these
 * helpers turn virtual times into real ones and read the media backwards,
 * a short window at a time, handing frames and sound on in virtual time.
 */

/** Real media time shown at virtual time `v` of a reversed clip. */
export function realSecs(mediaSecs: number, v: number): number {
  return Math.max(0, mediaSecs - v - 1e-3);
}

export interface TimedFrame<T> {
  timestamp: number;
  duration: number;
  canvas: T;
}

/** Window of real media decoded at a time, seconds. */
const VIDEO_WINDOW = 0.5;
const AUDIO_WINDOW = 1;

/**
 * Frames of `[fromV, toV)` virtual seconds, in virtual order, from a source
 * that decodes forwards. `copy` keeps each frame (decoders recycle their
 * canvases, and a window is held while it is played back to front).
 */
export async function* reverseFrames<T>(
  canvases: (start: number, end: number) => AsyncIterable<TimedFrame<T>>,
  mediaSecs: number,
  fromV: number,
  toV: number,
  copy: (c: T) => T,
  window = VIDEO_WINDOW,
): AsyncGenerator<TimedFrame<T>, void, unknown> {
  const lo = Math.max(0, mediaSecs - toV);
  let hi = Math.min(mediaSecs, mediaSecs - fromV);
  // Frames at or after this were handed on already (a frame that straddles
  // a window edge is decoded by both windows).
  let below = Infinity;
  while (hi > lo + 1e-6) {
    const a = Math.max(lo, hi - window);
    const frames: TimedFrame<T>[] = [];
    for await (const f of canvases(a, hi)) {
      if (f.timestamp < below) frames.push({ timestamp: f.timestamp, duration: f.duration, canvas: copy(f.canvas) });
    }
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i]!;
      below = Math.min(below, f.timestamp);
      yield { timestamp: mediaSecs - (f.timestamp + f.duration), duration: f.duration, canvas: f.canvas };
    }
    hi = a;
  }
}

export interface TimedSound {
  timestamp: number;
  duration: number;
  buffer: AudioBuffer;
}

/** Sound of `[fromV, toV)` virtual seconds, played backwards, in virtual order. */
export async function* reverseSound(
  buffers: (start: number, end: number) => AsyncIterable<TimedSound>,
  mediaSecs: number,
  fromV: number,
  toV: number,
  make: (channels: number, length: number, rate: number) => AudioBuffer = (c, l, r) => new AudioBuffer({ numberOfChannels: c, length: l, sampleRate: r }),
  window = AUDIO_WINDOW,
): AsyncGenerator<TimedSound, void, unknown> {
  const lo = Math.max(0, mediaSecs - toV);
  let hi = Math.min(mediaSecs, mediaSecs - fromV);
  let below = Infinity;
  while (hi > lo + 1e-6) {
    const a = Math.max(lo, hi - window);
    const blocks: TimedSound[] = [];
    for await (const b of buffers(a, hi)) if (b.timestamp < below - 1e-6) blocks.push(b);
    if (blocks.length) {
      const first = blocks[0]!;
      const rate = first.buffer.sampleRate;
      const channels = first.buffer.numberOfChannels;
      const length = blocks.reduce((n, b) => n + b.buffer.length, 0);
      const out = make(channels, length, rate);
      for (let ch = 0; ch < channels; ch++) {
        const dst = out.getChannelData(ch);
        // Fill from the end: the last sample decoded is the first heard.
        let w = length;
        for (const b of blocks) {
          const src = b.buffer.getChannelData(Math.min(ch, b.buffer.numberOfChannels - 1));
          for (let i = 0; i < src.length; i++) dst[--w] = src[i]!;
        }
      }
      const end = first.timestamp + length / rate;
      below = first.timestamp;
      yield { timestamp: mediaSecs - end, duration: length / rate, buffer: out };
    }
    hi = a;
  }
}

/** A copy of a decoded frame that outlives the decoder's canvas pool. */
export function copyCanvas<T extends HTMLCanvasElement | OffscreenCanvas>(c: T): T {
  const out = typeof document !== "undefined" ? document.createElement("canvas") : new OffscreenCanvas(c.width, c.height);
  out.width = c.width;
  out.height = c.height;
  (out.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null)?.drawImage(c, 0, 0);
  return out as T;
}
