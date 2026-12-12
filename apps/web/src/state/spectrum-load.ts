import { onSpectrumReady, setSpectrumLoader } from "../player/spectrum";
import { player } from "../player/playback-store";
import { playbackSource } from "./media-files";

/**
 * Feed audio visualisers: decode a media file's sound in pieces (never the
 * whole file in memory at once) for the spectrum analysis, and redraw the
 * viewer when an analysis is ready.
 */
setSpectrumLoader(async (fingerprint, onChunk) => {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
  let next = 0;
  for await (const b of new AudioBufferSink(track).buffers()) {
    const rate = b.buffer.sampleRate;
    const at = Math.round(b.timestamp * rate);
    // Gaps between packets are silence; overlaps are skipped.
    if (at > next) onChunk(new Float32Array(at - next), rate);
    const chans = b.buffer.numberOfChannels;
    const n = b.buffer.length;
    const skip = Math.max(0, next - at);
    if (skip >= n) continue;
    const mono = new Float32Array(n - skip);
    for (let ch = 0; ch < chans; ch++) {
      const d = b.buffer.getChannelData(ch);
      for (let i = skip; i < n; i++) mono[i - skip]! += d[i]! / chans;
    }
    onChunk(mono, rate);
    next = at + n;
  }
});

onSpectrumReady(() => player()?.refresh());
