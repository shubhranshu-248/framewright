/**
 * Shared types for the media-web package.
 */

/** A decoded video frame with its timestamp. */
export interface DecodedFrame {
  /** Frame index (0-based, from the container). */
  index: number;
  /** Presentation timestamp in microseconds (from WebCodecs). */
  timestampUs: number;
  /** Duration in microseconds. */
  durationUs: number;
  /** The VideoFrame object (must be close()d after use). */
  frame: VideoFrame;
}

/** A decoded audio chunk. */
export interface DecodedAudio {
  /** Presentation timestamp in microseconds. */
  timestampUs: number;
  /** Duration in microseconds. */
  durationUs: number;
  /** Decoded PCM data (float32, interleaved). */
  data: Float32Array;
  /** Number of channels. */
  channels: number;
  /** Sample rate in Hz. */
  sampleRate: number;
}

/** Statistics from a decode run. */
export interface DecodeStats {
  /** Total frames decoded. */
  frameCount: number;
  /** Total decode wall time in milliseconds. */
  totalDecodeMs: number;
  /** Per-frame decode times in milliseconds. */
  perFrameMs: number[];
  /** Average decode time per frame in milliseconds. */
  avgFrameMs: number;
  /** Minimum decode time per frame in milliseconds. */
  minFrameMs: number;
  /** Maximum decode time per frame in milliseconds. */
  maxFrameMs: number;
  /** Whether hardware acceleration was used. */
  hardwareAcceleration: string;
  /** Codec string reported by WebCodecs. */
  codec: string;
  /** Resolution. */
  width: number;
  height: number;
}

/** Full result of decoding a file. */
export interface DecodeResult {
  video: DecodeStats;
  audio: {
    sampleCount: number;
    sampleRate: number;
    channels: number;
    durationMs: number;
  } | null;
  /** Whether all frame indices match their expected timestamps. */
  timingVerified: boolean;
  errors: string[];
}

/** Messages from the host to the decode worker. */
export type DecodeWorkerCommand =
  | { type: "decode"; fileData: ArrayBuffer; expectedFps: number; expectedFpsDen: number }
  | { type: "abort" };

/** Messages from the decode worker to the host. */
export type DecodeWorkerEvent =
  | { type: "progress"; framesDecoded: number; totalFrames: number | null }
  | { type: "frame"; index: number; timestampUs: number; decodeMs: number }
  | { type: "done"; result: DecodeResult }
  | { type: "error"; message: string };
