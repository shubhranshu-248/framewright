/**
 * Media import, step 4: build the proxy that proxy-policy.ts asked for.
 *
 * H.264 at the tier's proxy height, constant frame rate and a key frame
 * every half second, so scrubbing only ever decodes a few frames. Audio is
 * kept as it is when the container allows. The original stays the source
 * for export (master plan: proxies only make preview fast).
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_MEDIUM,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny";
import type { ProxyDecision } from "./proxy-policy";

export interface ProxyOptions {
  /** Source frame rate from the probe; the proxy rounds it and caps it at 60. */
  fps: number;
  /** Write here (e.g. an OPFS file's writable) instead of into memory. */
  writable?: WritableStream<StreamTargetChunk>;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export class ProxyCancelledError extends Error {
  override name = "ProxyCancelledError";
}

/** Frame rate for the proxy: whole numbers keep the timeline frame-exact. */
export function proxyFrameRate(fps: number): number {
  if (!(fps > 0)) return 30;
  return Math.min(60, Math.max(1, Math.round(fps)));
}

/** Returns the proxy as a Blob, or null when it was written to `writable`. */
export async function makeProxy(file: Blob, decision: ProxyDecision, opts: ProxyOptions): Promise<Blob | null> {
  if (!decision.proxy || decision.height <= 0) throw new Error("this file does not need a proxy");
  const buffer = opts.writable ? null : new BufferTarget();
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: opts.writable ? false : "in-memory" }),
    target: buffer ?? new StreamTarget(opts.writable!, { chunked: true }),
  });
  const frameRate = proxyFrameRate(opts.fps);
  try {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        height: decision.height,
        codec: "avc",
        frameRate,
        quality: QUALITY_MEDIUM,
        keyFrameInterval: 0.5,
        forceTranscode: true,
      },
    });
    if (!conversion.isValid) {
      const why = conversion.discardedTracks.map((d) => d.reason).join(", ");
      throw new Error(`cannot build a proxy for this file (${why})`);
    }
    if (opts.onProgress) conversion.onProgress = (p) => opts.onProgress?.(p);
    const onAbort = () => void conversion.cancel();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await conversion.execute();
    } finally {
      opts.signal?.removeEventListener("abort", onAbort);
    }
    if (opts.signal?.aborted) throw new ProxyCancelledError("proxy cancelled");
    return buffer?.buffer ? new Blob([buffer.buffer], { type: "video/mp4" }) : null;
  } catch (e) {
    if (opts.signal?.aborted) throw new ProxyCancelledError("proxy cancelled");
    throw e;
  } finally {
    input.dispose();
  }
}
