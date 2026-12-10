/**
 * Paced playback measures for the P1 bench (PHASE-01.md section 3.2):
 *
 *   T2  4K60 single-layer playback against the wall clock: every frame is
 *       decoded, uploaded to a WebGPU canvas and presented on its vsync.
 *       GO on the high tier: no dropped frames.
 *   T3  A/V drift with the AudioWorklet as master clock: video frames are
 *       presented when the audio clock (samplesPlayed) reaches them, over
 *       the 10-minute fixture. GO: drift stays under one frame.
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
  /** Drift between presented frame time and clock time, in ms. */
  driftMs: { max: number; mean: number; p95: number };
  frameDurationMs: number;
}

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

/**
 * Present each decoded frame when `clockSecs()` reaches its timestamp.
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
  let presented = 0;
  let dropped = 0;
  let lastDue = 0;

  await decodeStream(track, async (frame) => {
    const due = frame.timestamp / 1_000_000;
    lastDue = due;
    for (;;) {
      const now = clockSecs();
      if (now >= due + frameSecs) {
        dropped++;
        return;
      }
      if (now >= due) break;
      await nextVsync();
    }
    device.queue.copyExternalImageToTexture(
      { source: frame },
      { texture: context.getCurrentTexture() },
      { width: Math.min(width, frame.displayWidth), height: Math.min(height, frame.displayHeight) },
    );
    // Positive drift = video ahead of the clock.
    drifts.push((due - clockSecs()) * 1000);
    presented++;
    await nextVsync();
  });

  context.unconfigure();
  return {
    mediaSecs: lastDue + frameSecs,
    presented,
    dropped,
    driftMs: summarise(drifts),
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
  outputLatencySecs: number;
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
  // Half a second of buffer survives main-thread hiccups while decoding.
  const capacity = Math.ceil(sampleRate / 2);
  const playback = new AudioPlayback(ctx, {
    capacity,
    workletUrl: "",
  });
  const workletUrl = new URL(
    "../../../packages/media-web/src/audio/worklet-processor.js",
    import.meta.url,
  ).href;
  await playback.init(workletUrl);

  const chunk = new Float32Array(2 * 1024);
  const feed = () => {
    while (playback.writeSamples(chunk) > 0) { /* fill until full */ }
  };
  feed();
  const feeder = setInterval(feed, 10);

  playback.play();
  await ctx.resume();
  const wallStart = performance.now();
  const latency = playback.outputLatency;
  const clock = () => Math.max(0, playback.samplesPlayed / sampleRate - latency);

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
    };
  } finally {
    clearInterval(feeder);
    playback.destroy();
    await ctx.close();
  }
}
