/**
 * Waveform peaks for the timeline: the loudest sample (all channels mixed
 * by taking the max) in each 1/rate-second bucket, scaled to 0..255. Decoded
 * block by block, so memory stays flat for long files.
 */

import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from "mediabunny";

export const PEAKS_PER_SECOND = 100;

/** Fold one block of planar samples into `out`, starting at second `t0`. */
export function foldPeaks(out: Uint8Array, channels: readonly Float32Array[], sampleRate: number, t0: number, rate = PEAKS_PER_SECOND): void {
  const n = channels[0]?.length ?? 0;
  for (let i = 0; i < n; i++) {
    const bucket = Math.floor((t0 + i / sampleRate) * rate);
    if (bucket < 0 || bucket >= out.length) continue;
    let m = 0;
    for (const ch of channels) {
      const v = Math.abs(ch[i] ?? 0);
      if (v > m) m = v;
    }
    const q = Math.min(255, Math.round(m * 255));
    if (q > out[bucket]!) out[bucket] = q;
  }
}

export async function makePeaks(file: Blob, rate = PEAKS_PER_SECOND): Promise<Uint8Array | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const duration = await track.computeDuration();
    const out = new Uint8Array(Math.max(1, Math.ceil(duration * rate)));
    const sink = new AudioBufferSink(track);
    for await (const { buffer, timestamp } of sink.buffers()) {
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      foldPeaks(out, channels, buffer.sampleRate, timestamp, rate);
    }
    return out;
  } finally {
    input.dispose();
  }
}
