/**
 * Media import, step 1: learn what a file is without decoding it.
 *
 * Reads only the container headers (Mediabunny), so probing a 4 GB file
 * takes milliseconds. The result decides whether the file can be edited
 * directly or needs a proxy first (see proxy-policy.ts).
 */

import { ALL_FORMATS, BlobSource, Input } from "mediabunny";

export interface VideoInfo {
  codec: string | null;
  /** Codec string for WebCodecs, e.g. "avc1.640028". */
  codecString: string | null;
  width: number;
  height: number;
  /** Best guess at the frame rate, frames per second. */
  fps: number;
  constantFrameRate: boolean;
  rotation: number;
  hdr: boolean;
  /** Whether this browser's WebCodecs can decode it. */
  canDecode: boolean;
}

export interface AudioInfo {
  codec: string | null;
  sampleRate: number;
  channels: number;
  canDecode: boolean;
}

export interface ProbeResult {
  name: string;
  bytes: number;
  mimeType: string;
  durationSecs: number;
  video: VideoInfo | null;
  audio: AudioInfo | null;
}

export class UnsupportedMediaError extends Error {
  constructor(name: string, cause?: unknown) {
    super(`${name} is not a video, audio or image file Framewright can read`);
    this.name = "UnsupportedMediaError";
    this.cause = cause;
  }
}

export async function probeMedia(file: Blob, name = (file as File).name ?? "file"): Promise<ProbeResult> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    let mimeType: string;
    try {
      mimeType = await input.getMimeType();
    } catch (e) {
      throw new UnsupportedMediaError(name, e);
    }
    const [videoTrack, audioTrack, durationSecs] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.computeDuration(),
    ]);

    let video: VideoInfo | null = null;
    if (videoTrack) {
      const [codec, codecString, rate, hdr, canDecode] = await Promise.all([
        videoTrack.getCodec(),
        videoTrack.getCodecParameterString(),
        videoTrack.computeFrameRateMetrics({ targetPacketCount: 120 }),
        videoTrack.hasHighDynamicRange(),
        safeCanDecode(() => videoTrack.canDecode()),
      ]);
      video = {
        codec,
        codecString,
        width: videoTrack.displayWidth,
        height: videoTrack.displayHeight,
        fps: rate.bestGuessFrameRate,
        constantFrameRate: rate.frameRateIsConstant,
        rotation: videoTrack.rotation,
        hdr,
        canDecode,
      };
    }

    let audio: AudioInfo | null = null;
    if (audioTrack) {
      const [codec, canDecode] = await Promise.all([
        audioTrack.getCodec(),
        safeCanDecode(() => audioTrack.canDecode()),
      ]);
      audio = {
        codec,
        sampleRate: audioTrack.sampleRate,
        channels: audioTrack.numberOfChannels,
        canDecode,
      };
    }

    if (!video && !audio) throw new UnsupportedMediaError(name);
    return { name, bytes: file.size, mimeType, durationSecs, video, audio };
  } finally {
    input.dispose();
  }
}

/** canDecode needs WebCodecs; where it is missing (tests, old browsers) the answer is "no". */
async function safeCanDecode(check: () => Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch {
    return false;
  }
}
