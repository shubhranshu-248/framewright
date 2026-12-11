/**
 * Paced playback measures for the P1 bench (PHASE-01.md section 3.2):
 *
 *   T2  4K60 single-layer playback against the wall clock: every frame is
 *       decoded, uploaded to a WebGPU canvas and presented on its vsync.
 *       GO on the high tier: no dropped frames after a 1 s warm-up
 *       (PHASE-01-DONE.md condition C1). Every drop is logged with its
 *       media time so start-up drops can be told from steady-state ones.
 *   T3  A/V drift over the 10-minute fixture (condition C2). The clock is
 *       the position the listener hears now, from getOutputTimestamp()
 *       interpolated to performance.now(), so it is smooth (not stepped
 *       per 128-sample render quantum) and includes output latency.
 *       Drift is measured at the moment each frame is handed to the
 *       compositor, and its growth over time is fitted by least squares.
 *       GO: max < 20.8 ms (PHASE-01.md 3.1) and slope within
 *       +-1 ms per 10 minutes.
 *
 * Both reuse the bench's streaming decoder, so no more than a few frames
 * are ever open at once.
 */

import { AudioPlayback } from "../../../packages/media-web/src/audio/playback.js";

export interface DemuxedTrackLike {
  config: VideoDecoderConfig;
  samples: { timestamp: number; duration: number }[];
}

export type DecodeStreamFn<T extends DemuxedTrackLike> = (
  track: T,
  onFrame: (frame: VideoFrame, index: number) => Promise<void> | void,
) => Promise<{ frameCount: number; totalMs: number }>;

export interface PacedResult {
  /** Seconds of media the run covered. */
  mediaSecs: number;
  /** Frames shown on their vsync. */
  presented: number;
  /** Frames skipped because they were already a frame late. */
  dropped: number;
  /** Frames dropped after the warm-up second. */
  droppedAfterWarmup: number;
  /** Media time (s) of every dropped frame. */
  dropTimes: number[];
  /** Drift between presented frame time and clock time, in ms. */
  driftMs: { max: number; mean: number; p95: number };
  /** Least-squares growth of drift, ms per 10 minutes of media. */
  driftSlopeMsPer10Min: number;
  /** Measured display refresh interval (median rAF delta), ms. */
  vsyncMs: number;
  frameDurationMs: number;
}

export const WARMUP_SECS = 1;

/** How far the drift clock starts behind the first decoded frame. */
export const PREROLL_SECS = 0.5;

/** Keep only the samples needed for the first `secs` seconds. */
export function firstSeconds<T extends DemuxedTrackLike>(track: T, secs: number): T {
  const limitUs = secs * 1_000_000;
  return { ...track, samples: track.samples.filter((s) => s.timestamp < limitUs) };
}

const nextVsync = () => new Promise<number>((r) => requestAnimationFrame(r));

function summarise(drifts: number[]): PacedResult["driftMs"] {
  if (drifts.length === 0) return { max: 0, mean: 0, p95: 0 };
  const abs = drifts.map(Math.abs).sort((a, b) => a - b);
  const p95 = abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.95))] ?? 0;
  return {
    max: abs.at(-1) ?? 0,
    mean: abs.reduce((a, b) => a + b, 0) / abs.length,
    p95,
  };
}

/** Slope of y over x by least squares (0 when there are fewer than 2 points). */
export function slope(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]!; sy += ys[i]!; }
  const mx = sx / n, my = sy / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx;
    num += dx * (ys[i]! - my);
    den += dx * dx;
  }
  return den === 0 ? 0 : num / den;
}

/**
 * Present each decoded frame on the vsync nearest its timestamp, as a real
 * player does (not the first vsync after it, which adds up to a whole
 * refresh of lag).
 * A frame whose time has passed by more than one frame duration is
 * counted as dropped and skipped, as a real player would.
 */
async function pacedPresent<T extends DemuxedTrackLike>(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  track: T,
  decodeStream: DecodeStreamFn<T>,
  fps: number,
  clockSecs: () => number,
): Promise<PacedResult> {
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("WebGPU canvas context unavailable");
  const width = track.config.codedWidth ?? 1920;
  const height = track.config.codedHeight ?? 1080;
  canvas.width = width;
  canvas.height = height;
  context.configure({
    device,
    format: navigator.gpu.getPreferredCanvasFormat(),
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
    alphaMode: "opaque",
  });

  const frameSecs = 1 / fps;
  const drifts: number[] = [];
  const driftAt: number[] = [];
  const dropTimes: number[] = [];
  let presented = 0;
  let lastDue = 0;

  // Track the refresh interval so "nearest vsync" works at 60, 120 or 144 Hz.
  const deltas: number[] = [];
  let lastVsync = 0;
  const vsync = async () => {
    const t = await nextVsync();
    if (lastVsync > 0) {
      deltas.push(t - lastVsync);
      if (deltas.length > 120) deltas.shift();
    }
    lastVsync = t;
  };
  const vsyncSecs = () => {
    if (deltas.length < 5) return 1 / 60;
    const sorted = [...deltas].sort((a, b) => a - b);
    return (sorted[sorted.length >> 1] ?? 16.7) / 1000;
  };

  await decodeStream(track, async (frame) => {
    const due = frame.timestamp / 1_000_000;
    lastDue = due;
    for (;;) {
      const now = clockSecs();
      if (now >= due + frameSecs) {
        dropTimes.push(due);
        return;
      }
      // Present on this vsync if it is the one closest to `due`.
      if (now + vsyncSecs() / 2 >= due) break;
      await vsync();
    }
    device.queue.copyExternalImageToTexture(
      { source: frame },
      { texture: context.getCurrentTexture() },
      { width: Math.min(width, frame.displayWidth), height: Math.min(height, frame.displayHeight) },
    );
    // Positive drift = video ahead of the clock.
    drifts.push((due - clockSecs()) * 1000);
    driftAt.push(due);
    presented++;
    await vsync();
  });

  context.unconfigure();
  return {
    mediaSecs: lastDue + frameSecs,
    presented,
    dropped: dropTimes.length,
    droppedAfterWarmup: dropTimes.filter((t) => t >= WARMUP_SECS).length,
    dropTimes,
    driftMs: summarise(drifts),
    driftSlopeMsPer10Min: slope(driftAt, drifts) * 600,
    vsyncMs: vsyncSecs() * 1000,
    frameDurationMs: frameSecs * 1000,
  };
}

/** T2: present against the wall clock. */
export async function measurePacedWallClock<T extends DemuxedTrackLike>(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  track: T,
  decodeStream: DecodeStreamFn<T>,
  fps: number,
): Promise<PacedResult> {
  let start = -1;
  const clock = () => {
    const now = performance.now();
    if (start < 0) start = now;
    return (now - start) / 1000;
  };
  return pacedPresent(device, canvas, track, decodeStream, fps, clock);
}

export interface DriftResult extends PacedResult {
  /** Audio seconds played vs wall seconds elapsed (1.0 = no underruns). */
  audioToWallRatio: number;
  /** Seconds of audio the worklet had to fill with silence. */
  underrunSecs: number;
  sampleRate: number;
  /** Output latency as reported by the AudioContext (0 if unknown). */
  outputLatencySecs: number;
  /** Which clock drove presentation. */
  clockSource: "outputTimestamp" | "samplesPlayed";
  /** Pass rule used, ms (PHASE-01.md 3.1). */
  limitMs: number;
}

/**
 * T3: the AudioWorklet plays silence from the ring buffer and its
 * samplesPlayed counter is the master clock; video follows it.
 */
export async function measureAvDrift<T extends DemuxedTrackLike>(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  track: T,
  decodeStream: DecodeStreamFn<T>,
  fps: number,
): Promise<DriftResult> {
  const ctx = new AudioContext({ latencyHint: "playback" });
  const sampleRate = ctx.sampleRate;
  // One second of buffer rides out main-thread hiccups while decoding. The
  // bench feeds silence from a timer; the product feeds from the audio
  // worker, so underruns here say little about the product.
  const capacity = sampleRate;
  const playback = new AudioPlayback(ctx, {
    capacity,
    workletUrl: "",
  });
  const workletUrl = new URL(
    "../../../packages/media-web/src/audio/worklet-processor.js",
    import.meta.url,
  ).href;
  await playback.init(workletUrl);

  // Keep the ring buffer full of silence from a worker, so a busy main
  // thread (decode callbacks, uploads) cannot starve the audio. The buffer
  // starts zeroed, so advancing the write index is enough. Indices match
  // playback.ts (0 = write, 1 = read).
  const feederSrc = `onmessage = (e) => {
    const { sab, capacity } = e.data;
    const ctl = new Int32Array(sab, 0, 4);
    const fill = () => {
      const read = Atomics.load(ctl, 1);
      Atomics.store(ctl, 0, (read - 1 + capacity) % capacity);
    };
    fill();
    setInterval(fill, 5);
  };`;
  const feederUrl = URL.createObjectURL(new Blob([feederSrc], { type: "text/javascript" }));
  const feeder = new Worker(feederUrl);
  feeder.postMessage({ sab: playback.sharedBuffer, capacity: playback.ringCapacity });

  playback.play();
  await ctx.resume();
  const wallStart = performance.now();
  const latency = playback.outputLatency;

  // Heard position: getOutputTimestamp() maps context time at the speaker
  // to performance.now(); extrapolate from there so the clock is smooth.
  const ts0 = ctx.getOutputTimestamp?.();
  const useTs = !!ts0 && typeof ts0.contextTime === "number" && typeof ts0.performanceTime === "number";
  const heardNow = useTs
    ? () => {
        const ts = ctx.getOutputTimestamp();
        return (ts.contextTime ?? 0) + (performance.now() - (ts.performanceTime ?? 0)) / 1000;
      }
    : () => playback.samplesPlayed / sampleRate - latency;
  // Pre-roll, as a player does: the clock starts when the first frame is
  // decoded, PREROLL_SECS behind, so the decoder fills its queue before
  // frames fall due. P1-08 (c1c2) showed every drop and spike in the
  // first ~9 s without it.
  let origin: number | null = null;
  const clock = () => {
    const now = heardNow();
    origin ??= now;
    return now - origin - PREROLL_SECS;
  };

  try {
    const result = await pacedPresent(device, canvas, track, decodeStream, fps, clock);
    const wallSecs = (performance.now() - wallStart) / 1000;
    const audioSecs = playback.samplesPlayed / sampleRate;
    return {
      ...result,
      audioToWallRatio: audioSecs / wallSecs,
      underrunSecs: Math.max(0, wallSecs - audioSecs - latency),
      sampleRate,
      outputLatencySecs: latency,
      clockSource: useTs ? "outputTimestamp" : "samplesPlayed",
      // PHASE-01.md 3.1: "< 20.8 ms at 48 kHz" (one audio frame).
      limitMs: 20.8,
    };
  } finally {
    feeder.terminate();
    URL.revokeObjectURL(feederUrl);
    playback.destroy();
    await ctx.close();
  }
}
