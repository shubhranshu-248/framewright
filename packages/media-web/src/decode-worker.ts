/**
 * Decode worker — runs in a Web Worker.
 *
 * Receives a media file as an ArrayBuffer, decodes video and audio frames
 * with WebCodecs (hardware acceleration preferred), and reports per-frame
 * timing back to the host. Used by the spike to verify that every frame
 * decodes and that timestamps match the expected frame rate.
 *
 * In the spike, we use mp4box.js to demux MP4 containers into
 * EncodedVideoChunk / EncodedAudioChunk. The full pipeline (P2) replaces
 * this with Mediabunny.
 *
 * This file is imported as a Worker URL by the host (decode-worker-host.ts).
 */

/// <reference lib="WebWorker" />

import type {
  DecodeWorkerCommand,
  DecodeWorkerEvent,
  DecodeResult,
  DecodeStats,
} from "./types.js";

declare const self: DedicatedWorkerGlobalScope;

/** Flicks per second — must match fw-core. */
const FLICKS_PER_SECOND = 705_600_000n;

/** Convert microseconds to flicks (bigint for exactness). */
function usToFlicks(us: number): bigint {
  return (BigInt(us) * FLICKS_PER_SECOND) / 1_000_000n;
}

/** Flicks per frame for a given fps_num/fps_den. */
function flicksPerFrame(fpsNum: number, fpsDen: number): bigint {
  return (FLICKS_PER_SECOND * BigInt(fpsDen)) / BigInt(fpsNum);
}

/**
 * Verify that a frame's timestamp matches its expected position.
 * Returns true if within half a frame duration of the expected time.
 */
function verifyFrameTiming(
  frameIndex: number,
  timestampUs: number,
  fpsNum: number,
  fpsDen: number,
): boolean {
  const frameFlicks = flicksPerFrame(fpsNum, fpsDen);
  const expectedFlicks = BigInt(frameIndex) * frameFlicks;
  const actualFlicks = usToFlicks(timestampUs);
  const tolerance = frameFlicks / 2n;
  const diff = expectedFlicks > actualFlicks
    ? expectedFlicks - actualFlicks
    : actualFlicks - expectedFlicks;
  return diff <= tolerance;
}

function post(event: DecodeWorkerEvent): void {
  self.postMessage(event);
}

self.onmessage = async (e: MessageEvent<DecodeWorkerCommand>) => {
  const cmd = e.data;

  if (cmd.type === "abort") {
    self.close();
    return;
  }

  if (cmd.type === "decode") {
    try {
      await decodeFile(cmd.fileData, cmd.expectedFps, cmd.expectedFpsDen);
    } catch (err) {
      post({ type: "error", message: String(err) });
    }
  }
};

async function decodeFile(
  fileData: ArrayBuffer,
  fpsNum: number,
  fpsDen: number,
): Promise<void> {
  // For the spike we need a demuxer to extract encoded chunks from MP4.
  // We'll use a lightweight approach: parse the MP4 with mp4box.js
  // (bundled separately) or fall back to a simpler method.
  //
  // Since this is the spike, we demonstrate the WebCodecs decode path.
  // The actual demux uses the global `MP4Box` if available (loaded by
  // the spike page), otherwise we report that demux is needed.

  const mp4boxAvailable = typeof (self as any).MP4Box !== "undefined";

  if (!mp4boxAvailable) {
    // Without a demuxer, demonstrate WebCodecs availability and report.
    await decodeWithoutDemux(fpsNum, fpsDen);
    return;
  }

  await decodeWithMp4box(fileData, fpsNum, fpsDen);
}

/**
 * Decode using mp4box.js for demuxing (spike path).
 */
async function decodeWithMp4box(
  fileData: ArrayBuffer,
  fpsNum: number,
  fpsDen: number,
): Promise<void> {
  const MP4Box = (self as any).MP4Box;
  const mp4File = MP4Box.createFile();

  const videoFrames: { index: number; timestampUs: number; decodeMs: number }[] = [];
  const errors: string[] = [];
  let timingVerified = true;
  let videoConfig: VideoDecoderConfig | null = null;
  let frameIndex = 0;

  // Promise that resolves when all frames are decoded
  let resolveAllDecoded: () => void;
  const allDecoded = new Promise<void>((resolve) => {
    resolveAllDecoded = resolve;
  });

  let totalExpectedFrames = 0;
  let decodedCount = 0;

  // Video decoder
  const videoDecoder = new VideoDecoder({
    output: (frame: VideoFrame) => {
      const decodeEnd = performance.now();
      const decodeMs = decodeEnd - (frameDecodeStart.get(frameIndex) ?? decodeEnd);

      const timestampUs = frame.timestamp;
      const idx = decodedCount;

      // Verify timing
      if (!verifyFrameTiming(idx, timestampUs, fpsNum, fpsDen)) {
        timingVerified = false;
        errors.push(
          `Frame ${idx}: timestamp ${timestampUs}µs does not match expected ` +
          `position at ${fpsNum}/${fpsDen} fps`,
        );
      }

      videoFrames.push({ index: idx, timestampUs, decodeMs });

      post({
        type: "frame",
        index: idx,
        timestampUs,
        decodeMs,
      });

      post({
        type: "progress",
        framesDecoded: decodedCount + 1,
        totalFrames: totalExpectedFrames || null,
      });

      decodedCount++;
      frame.close();

      if (totalExpectedFrames > 0 && decodedCount >= totalExpectedFrames) {
        resolveAllDecoded!();
      }
    },
    error: (err: DOMException) => {
      errors.push(`VideoDecoder error: ${err.message}`);
    },
  });

  const frameDecodeStart = new Map<number, number>();

  // Set up mp4box callbacks
  mp4File.onReady = (info: any) => {
    const videoTrack = info.tracks.find((t: any) => t.type === "video");
    if (!videoTrack) {
      post({ type: "error", message: "No video track found" });
      return;
    }

    totalExpectedFrames = videoTrack.nb_samples;

    // Build codec string from mp4box info
    const codecStr = videoTrack.codec;

    videoConfig = {
      codec: codecStr,
      codedWidth: videoTrack.video.width,
      codedHeight: videoTrack.video.height,
      hardwareAcceleration: "prefer-hardware" as HardwareAcceleration,
      description: extractDescription(mp4File, videoTrack.id),
    };

    videoDecoder.configure(videoConfig);
    mp4File.setExtractionOptions(videoTrack.id, null, {
      nbSamples: Infinity,
    });
    mp4File.start();
  };

  mp4File.onSamples = (_trackId: number, _user: any, samples: any[]) => {
    for (const sample of samples) {
      const chunk = new EncodedVideoChunk({
        type: sample.is_sync ? "key" : "delta",
        timestamp: (sample.cts * 1_000_000) / sample.timescale,
        duration: (sample.duration * 1_000_000) / sample.timescale,
        data: sample.data,
      });

      frameDecodeStart.set(frameIndex, performance.now());
      frameIndex++;

      videoDecoder.decode(chunk);
    }
  };

  // Feed data to mp4box
  (fileData as any).fileStart = 0;
  mp4File.appendBuffer(fileData);
  mp4File.flush();

  // Wait for all frames
  await allDecoded;
  await videoDecoder.flush();
  videoDecoder.close();

  // Build stats. videoConfig is assigned in the mp4box onReady callback,
  // which TypeScript's flow analysis cannot see, so re-widen it here.
  const usedConfig = videoConfig as VideoDecoderConfig | null;
  const perFrameMs = videoFrames.map((f) => f.decodeMs);
  const totalDecodeMs = perFrameMs.reduce((a, b) => a + b, 0);

  const stats: DecodeStats = {
    frameCount: videoFrames.length,
    totalDecodeMs,
    perFrameMs,
    avgFrameMs: totalDecodeMs / videoFrames.length,
    minFrameMs: Math.min(...perFrameMs),
    maxFrameMs: Math.max(...perFrameMs),
    hardwareAcceleration: usedConfig?.hardwareAcceleration ?? "unknown",
    codec: usedConfig?.codec ?? "unknown",
    width: usedConfig?.codedWidth ?? 0,
    height: usedConfig?.codedHeight ?? 0,
  };

  const result: DecodeResult = {
    video: stats,
    audio: null, // Audio decode added in next iteration
    timingVerified,
    errors,
  };

  post({ type: "done", result });
}

/**
 * When no demuxer is available, test WebCodecs presence and report.
 * This path is a fallback for environments where mp4box.js isn't loaded.
 */
async function decodeWithoutDemux(
  fpsNum: number,
  fpsDen: number,
): Promise<void> {
  const hasVideoDecoder = typeof VideoDecoder !== "undefined";
  const hasAudioDecoder = typeof AudioDecoder !== "undefined";
  const hasVideoEncoder = typeof VideoEncoder !== "undefined";

  // Check H.264 decode support
  let h264Support = "unknown";
  if (hasVideoDecoder) {
    try {
      const support = await VideoDecoder.isConfigSupported({
        codec: "avc1.640028",
        codedWidth: 1920,
        codedHeight: 1080,
        hardwareAcceleration: "prefer-hardware",
      });
      h264Support = support.supported ? "supported" : "unsupported";
    } catch {
      h264Support = "error";
    }
  }

  post({
    type: "error",
    message:
      `Demuxer not loaded (mp4box.js). WebCodecs: VideoDecoder=${hasVideoDecoder}, ` +
      `AudioDecoder=${hasAudioDecoder}, VideoEncoder=${hasVideoEncoder}, ` +
      `H.264 1080p HW decode=${h264Support}. ` +
      `fps=${fpsNum}/${fpsDen}, flicksPerFrame=${flicksPerFrame(fpsNum, fpsDen).toString()}. ` +
      `Load mp4box.js in the spike page to enable full decode testing.`,
  });
}

/**
 * Extract the codec-specific description (avcC / hvcC box) from mp4box.
 */
function extractDescription(mp4File: any, trackId: number): Uint8Array | undefined {
  const track = mp4File.getTrackById(trackId);
  if (!track) return undefined;

  for (const entry of track.mdia.minf.stbl.stsd.entries) {
    const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
    if (box) {
      const stream = new (self as any).MP4Box.DataStream(
        undefined,
        0,
        (self as any).MP4Box.DataStream.BIG_ENDIAN,
      );
      box.write(stream);
      return new Uint8Array(stream.buffer, 8); // skip box header
    }
  }
  return undefined;
}
