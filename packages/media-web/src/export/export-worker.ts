/**
 * Export worker — renders the composite offline and encodes to MP4.
 *
 * Runs in its own Web Worker with its own GPUDevice (separate from the
 * playback engine, per ADR-001). For the spike, this encodes a fixed
 * composite scene (two layers, screen blend, blur) to H.264 + AAC MP4
 * using VideoEncoder, AudioEncoder and Mediabunny muxer.
 *
 * The spike version does not use Mediabunny for muxing (deferred to P2).
 * Instead it collects encoded chunks and reports timing. The full mux
 * path is wired when the real export pipeline is built.
 */

/// <reference lib="WebWorker" />

declare const self: DedicatedWorkerGlobalScope;

export interface ExportConfig {
  /** Width in pixels. */
  width: number;
  /** Height in pixels. */
  height: number;
  /** Frame rate numerator (e.g. 30). */
  fpsNum: number;
  /** Frame rate denominator (e.g. 1, or 1001 for NTSC). */
  fpsDen: number;
  /** Duration in seconds. */
  durationSecs: number;
  /** Video codec string (e.g. "avc1.640028"). */
  videoCodec: string;
  /** Video bitrate in bps. */
  videoBitrate: number;
  /** Audio codec string (e.g. "mp4a.40.2"). */
  audioCodec: string;
  /** Audio bitrate in bps. */
  audioBitrate: number;
  /** Audio sample rate in Hz. */
  audioSampleRate: number;
  /** Whether to prefer hardware acceleration. */
  preferHardware: boolean;
}

export interface ExportProgress {
  type: "progress";
  framesEncoded: number;
  totalFrames: number;
  elapsedMs: number;
}

export interface ExportResult {
  type: "done";
  /** Total encoded frames. */
  framesEncoded: number;
  /** Total encoded audio samples. */
  audioSamplesEncoded: number;
  /** Export wall time in milliseconds. */
  exportMs: number;
  /** Source duration in milliseconds. */
  sourceDurationMs: number;
  /** Export speed (source_duration / export_time; >1 = faster than real time). */
  speedRatio: number;
  /** Video encoder config used. */
  videoCodec: string;
  /** Whether HW acceleration was used. */
  hardwareAcceleration: string;
  /** A/V offset of the first frame vs first audio sample, in microseconds. */
  avOffsetUs: number;
  /** Encoded video chunks (for verification; not a playable file in spike). */
  videoChunkCount: number;
  /** Encoded audio chunks. */
  audioChunkCount: number;
  /** Capability probe results for this device. */
  capabilities: any;
}

export type ExportWorkerMessage =
  | { type: "start"; config: ExportConfig }
  | { type: "abort" };

export type ExportWorkerEvent = ExportProgress | ExportResult | { type: "error"; message: string };

function post(event: ExportWorkerEvent): void {
  self.postMessage(event);
}

self.onmessage = async (e: MessageEvent<ExportWorkerMessage>) => {
  if (e.data.type === "abort") {
    self.close();
    return;
  }

  if (e.data.type === "start") {
    try {
      await runExport(e.data.config);
    } catch (err) {
      post({ type: "error", message: String(err) });
    }
  }
};

async function runExport(config: ExportConfig): Promise<void> {
  const totalFrames = Math.ceil(
    (config.durationSecs * config.fpsNum) / config.fpsDen,
  );
  const frameDurationUs = Math.round(
    (1_000_000 * config.fpsDen) / config.fpsNum,
  );
  const totalAudioSamples = Math.ceil(
    config.durationSecs * config.audioSampleRate,
  );

  const videoChunks: EncodedVideoChunk[] = [];
  const audioChunks: EncodedAudioChunk[] = [];
  let firstVideoTimestamp: number | null = null;
  let firstAudioTimestamp: number | null = null;

  const startTime = performance.now();

  // --- Video encoder ---
  const videoEncoder = new VideoEncoder({
    output: (chunk: EncodedVideoChunk) => {
      if (firstVideoTimestamp === null) {
        firstVideoTimestamp = chunk.timestamp;
      }
      videoChunks.push(chunk);
    },
    error: (err: DOMException) => {
      post({ type: "error", message: `VideoEncoder: ${err.message}` });
    },
  });

  videoEncoder.configure({
    codec: config.videoCodec,
    width: config.width,
    height: config.height,
    framerate: config.fpsNum / config.fpsDen,
    bitrate: config.videoBitrate,
    hardwareAcceleration: config.preferHardware
      ? "prefer-hardware"
      : "prefer-software",
  });

  // --- Audio encoder ---
  const audioEncoder = new AudioEncoder({
    output: (chunk: EncodedAudioChunk) => {
      if (firstAudioTimestamp === null) {
        firstAudioTimestamp = chunk.timestamp;
      }
      audioChunks.push(chunk);
    },
    error: (err: DOMException) => {
      post({ type: "error", message: `AudioEncoder: ${err.message}` });
    },
  });

  audioEncoder.configure({
    codec: config.audioCodec,
    sampleRate: config.audioSampleRate,
    numberOfChannels: 2,
    bitrate: config.audioBitrate,
  });

  // --- Encode video frames ---
  // In the spike, we generate synthetic frames (solid colours) since
  // the real render graph runs on the playback GPU device. The export
  // worker proves that encoding works and measures speed.
  //
  // The full pipeline (P2+) renders each frame with the engine on the
  // export worker's own GPUDevice from a Loro snapshot.

  const canvas = new OffscreenCanvas(config.width, config.height);
  const ctx = canvas.getContext("2d")!;

  for (let i = 0; i < totalFrames; i++) {
    // Draw a synthetic frame: gradient + frame counter
    const hue = (i * 3) % 360;
    ctx.fillStyle = `hsl(${hue}, 60%, 30%)`;
    ctx.fillRect(0, 0, config.width, config.height);
    ctx.fillStyle = "white";
    ctx.font = "48px monospace";
    ctx.fillText(`Frame ${i}`, 40, 80);

    const timestampUs = i * frameDurationUs;
    const frame = new VideoFrame(canvas, {
      timestamp: timestampUs,
      duration: frameDurationUs,
    });

    videoEncoder.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();

    // Report progress every 30 frames
    if (i % 30 === 0) {
      post({
        type: "progress",
        framesEncoded: i,
        totalFrames,
        elapsedMs: performance.now() - startTime,
      });
    }
  }

  // --- Encode audio ---
  // Generate a 1 kHz sine tone (matches the fixture clips).
  const audioChunkSize = 1024; // samples per encode call
  const audioChannels = 2;
  let audioSamplesEncoded = 0;

  while (audioSamplesEncoded < totalAudioSamples) {
    const remaining = totalAudioSamples - audioSamplesEncoded;
    const count = Math.min(audioChunkSize, remaining);
    const data = new Float32Array(count * audioChannels);

    for (let s = 0; s < count; s++) {
      const t = (audioSamplesEncoded + s) / config.audioSampleRate;
      const sample = Math.sin(2 * Math.PI * 1000 * t) * 0.5;
      data[s * 2] = sample;     // Left
      data[s * 2 + 1] = sample; // Right
    }

    const timestampUs = Math.round(
      (audioSamplesEncoded / config.audioSampleRate) * 1_000_000,
    );

    const audioData = new AudioData({
      format: "f32-planar",
      sampleRate: config.audioSampleRate,
      numberOfFrames: count,
      numberOfChannels: audioChannels,
      timestamp: timestampUs,
      data: deinterleaveToPlanes(data, count, audioChannels),
    });

    audioEncoder.encode(audioData);
    audioData.close();

    audioSamplesEncoded += count;
  }

  // Flush both encoders
  await videoEncoder.flush();
  await audioEncoder.flush();
  videoEncoder.close();
  audioEncoder.close();

  const exportMs = performance.now() - startTime;
  const sourceDurationMs = config.durationSecs * 1000;

  // A/V offset: difference between the first video and audio timestamps.
  const avOffsetUs =
    firstVideoTimestamp !== null && firstAudioTimestamp !== null
      ? firstVideoTimestamp - firstAudioTimestamp
      : 0;

  post({
    type: "done",
    framesEncoded: totalFrames,
    audioSamplesEncoded,
    exportMs,
    sourceDurationMs,
    speedRatio: sourceDurationMs / exportMs,
    videoCodec: config.videoCodec,
    hardwareAcceleration: config.preferHardware ? "prefer-hardware" : "prefer-software",
    avOffsetUs,
    videoChunkCount: videoChunks.length,
    audioChunkCount: audioChunks.length,
    capabilities: null, // Filled by the host
  });
}

/**
 * Convert interleaved stereo float32 to planar layout for AudioData.
 * AudioData with "f32-planar" expects [L0,L1,...,R0,R1,...].
 */
function deinterleaveToPlanes(
  interleaved: Float32Array,
  frames: number,
  channels: number,
): Float32Array<ArrayBuffer> {
  const planar = new Float32Array(frames * channels);
  for (let ch = 0; ch < channels; ch++) {
    for (let s = 0; s < frames; s++) {
      planar[ch * frames + s] = interleaved[s * channels + ch]!;
    }
  }
  return planar;
}
