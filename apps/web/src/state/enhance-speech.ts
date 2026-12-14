import { flicksToSeconds, type ClipView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { exportSource } from "./media-files";
import { useProject } from "./project";

/**
 * Enhance speech (8.8 voice clean-up): the clip's sound is run through
 * GTCRN, a small neural speech enhancer (MIT, about 200 kB, ADR-015), on
 * this device. The cleaned sound is saved as a new FLAC in the media pool
 * and the clip plays it instead, so playback and export cost nothing extra
 * and the original stays untouched (Undo, or swap the media back).
 */

/** GTCRN runs at 48 kHz in frames of 768 samples. */
export const RATE = 48000;
/** Silence before the sound so the model is loaded when speech arrives. */
const PAD = 0.25;
/** Samples the model's output lags its input: five 128-sample blocks of buffering plus the model's own look-ahead and resampling (measured). */
export const LATENCY = 1530;

export type EnhanceStage = { kind: "idle" } | { kind: "working"; clip: string; progress: number } | { kind: "error"; clip: string; message: string };

export const useEnhance = create<{ stage: EnhanceStage }>(() => ({ stage: { kind: "idle" } }));

/** Strength choices: how much of the cleaned voice replaces the original. */
export const STRENGTHS = [
  { value: 1, label: "Full" },
  { value: 0.7, label: "Strong" },
  { value: 0.4, label: "Light" },
] as const;

/**
 * Line the model's output up with the input and blend: `wet` lags `dry` by
 * `latency` samples; the result has `length` samples, `strength` of the
 * cleaned voice and the rest of the original.
 */
export function blend(dry: Float32Array, wet: Float32Array, latency: number, strength: number, length: number): Float32Array {
  const out = new Float32Array(length);
  const s = Math.min(1, Math.max(0, strength));
  for (let i = 0; i < length; i++) {
    const w = wet[i + latency] ?? 0;
    const d = dry[i] ?? 0;
    out[i] = s * w + (1 - s) * d;
  }
  return out;
}

/** The lag (0..max samples) at which `wet` best matches `dry`, for checking the model's latency. */
export function bestLag(dry: Float32Array, wet: Float32Array, max = 2048): number {
  let best = 0;
  let score = -Infinity;
  const n = Math.min(dry.length, wet.length - max);
  for (let lag = 0; lag <= max; lag++) {
    let s = 0;
    for (let i = 0; i < n; i += 2) s += dry[i]! * wet[i + lag]!;
    if (s > score) {
      score = s;
      best = lag;
    }
  }
  return best;
}

/** Seconds of sound cleaned at a time, so memory stays small on long files. */
export const CHUNK_SECS = 60;
/**
 * Seconds run through the model before each chunk and thrown away, so it has
 * settled. A whole number of the model's 768-sample frames (256, about 4 s), and chunks
 * start on whole minutes (3,750 frames), so every chunk sees the sound cut
 * into frames exactly as one long run would.
 */
export const LEAD_SECS = (256 * 768) / RATE;

/** The pieces to clean: run the model over [from, to), keep [keep, to). */
export function chunksOf(end: number, size = CHUNK_SECS, lead = LEAD_SECS): { from: number; keep: number; to: number }[] {
  const out: { from: number; keep: number; to: number }[] = [];
  for (let keep = 0; keep < end; keep += size) out.push({ from: Math.max(0, keep - lead), keep, to: Math.min(end, keep + size) });
  return out;
}

type Sink = { buffers(from: number, to: number): AsyncIterable<{ timestamp: number; buffer: AudioBuffer }> };

/** Part of a file's sound, mixed to mono, at its own rate. */
async function decodeMono(sink: Sink, rate: number, from: number, to: number): Promise<Float32Array> {
  const mono = new Float32Array(Math.max(1, Math.ceil((to - from) * rate)));
  for await (const b of sink.buffers(from, to)) {
    const at = Math.round((b.timestamp - from) * rate);
    const chans = b.buffer.numberOfChannels;
    for (let ch = 0; ch < chans; ch++) {
      const d = b.buffer.getChannelData(ch);
      for (let i = 0; i < d.length; i++) {
        const k = at + i;
        if (k >= 0 && k < mono.length) mono[k] = mono[k]! + d[i]! / chans;
      }
    }
  }
  return mono;
}

/**
 * The whole sound of a media file cleaned and blended at `strength`, at
 * 48 kHz, `length` samples long. Worked a minute at a time (each with a
 * second of lead-in), so a two-hour file needs the result and one minute in
 * memory rather than several copies of the whole file.
 */
async function cleanFile(fingerprint: string, strength: number, length: number, onProgress: (f: number) => void): Promise<Float32Array> {
  const src = await exportSource(fingerprint);
  if (!src || src.proxy) throw new Error("the original file is offline; relink it first");
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
    const rate = track.sampleRate;
    const end = await track.computeDuration();
    const sink = new AudioBufferSink(track);
    const voice = new Float32Array(Math.max(length, Math.ceil(end * RATE)));
    const parts = chunksOf(end);
    for (const [i, c] of parts.entries()) {
      const mono = await decodeMono(sink, rate, c.from, c.to);
      const { dry, wet } = await runGtcrn(mono, rate, (f) => onProgress((i + f) / parts.length));
      const piece = blend(dry, wet, LATENCY, strength, Math.round((c.to - c.from) * RATE));
      const skip = Math.round((c.keep - c.from) * RATE);
      const at = Math.round(c.keep * RATE);
      voice.set(piece.subarray(skip, skip + Math.max(0, voice.length - at)), at);
    }
    return voice;
  } finally {
    input.dispose();
  }
}

/** The model's engine, fetched once per session. */
let gtcrnWasm: Promise<ArrayBuffer> | null = null;

/**
 * Run GTCRN over mono sound offline. Returns the dry input and the model's
 * output, both at 48 kHz and starting at the sound's first sample (the
 * output still lags by LATENCY).
 */
export async function runGtcrn(mono: Float32Array, rate: number, onProgress: (f: number) => void): Promise<{ dry: Float32Array; wet: Float32Array }> {
  const { GtcrnWorkletNode, loadGtcrn } = await import("@sapphi-red/web-noise-suppressor");
  const [{ default: workletUrl }, { default: wasmUrl }] = await Promise.all([
    import("@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url"),
    import("@sapphi-red/web-noise-suppressor/gtcrn.wasm?url"),
  ]);
  const seconds = mono.length / rate;
  const total = Math.ceil((PAD + seconds) * RATE) + LATENCY + 768;
  const ctx = new OfflineAudioContext(2, total, RATE);
  gtcrnWasm ??= loadGtcrn({ url: wasmUrl });
  const wasmBinary = await gtcrnWasm;
  await ctx.audioWorklet.addModule(workletUrl);
  const buf = ctx.createBuffer(1, mono.length, rate);
  buf.copyToChannel(mono as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const node = new GtcrnWorkletNode(ctx as unknown as AudioContext, { maxChannels: 1, wasmBinary });
  const merge = ctx.createChannelMerger(2);
  src.connect(node);
  node.connect(merge, 0, 0);
  src.connect(merge, 0, 1);
  merge.connect(ctx.destination);
  src.start(PAD);
  // Let the model load on the audio thread before any sound reaches it.
  void ctx.suspend(128 / RATE).then(() => setTimeout(() => void ctx.resume(), 300));
  const step = Math.max(1, Math.ceil(seconds / 50));
  for (let t = step; t < PAD + seconds; t += step) {
    const at = Math.round((t * RATE) / 128) * 128;
    void ctx.suspend(at / RATE).then(() => {
      onProgress(Math.min(1, t / (PAD + seconds)));
      void ctx.resume();
    });
  }
  const out = await ctx.startRendering();
  node.destroy();
  const skip = Math.round(PAD * RATE);
  return { dry: out.getChannelData(1).slice(skip), wet: out.getChannelData(0).slice(skip) };
}

/**
 * Enhance the speech of a clip: clean its media's sound, add the result to
 * the media pool and have the clip (its detached sound, for video) play it.
 * Returns true when the clip was changed.
 */
export async function enhanceSpeech(clipId: string, strength: number): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session || useEnhance.getState().stage.kind === "working") return false;
  const view = session.view();
  const clip: ClipView | undefined = view.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  const media = clip && view.media.find((m) => m.id === clip.media);
  if (!clip || !media || !media.hasAudio) return false;
  const set = (stage: EnhanceStage) => useEnhance.setState({ stage });
  set({ kind: "working", clip: clipId, progress: 0 });
  try {
    // As long as the media, so every clip range that fits the original fits this too.
    const length = Math.ceil(flicksToSeconds(media.duration) * RATE);
    const voice = await cleanFile(media.fingerprint, strength, length, (f) => set({ kind: "working", clip: clipId, progress: 0.02 + f * 0.88 }));
    const { encodeFlac } = await import("../export/flac");
    const base = media.name.replace(/\.[^.]+$/, "");
    // Kept in the browser's storage like a recording, so the clip still
    // plays after a reload.
    const { keepFile } = await import("./keep");
    const { file, handle } = await keepFile("enhanced", `${base} (enhanced).flac`, new Blob([encodeFlac([voice], RATE, 24)]), "audio/flac");
    const { importFiles } = await import("./import");
    const got = await importFiles([file], [handle]);
    const added = got.added[0];
    if (!added) throw new Error(got.failed[0]?.reason ?? "the cleaned sound could not be added");
    const now = session.view();
    const still = now.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
    if (!still) throw new Error("the clip was removed while its speech was being cleaned");
    const isVideo = now.tracks.find((t) => t.clips.some((c) => c.id === clipId))?.kind === "video" && media.hasVideo;
    if (isVideo) session.detachAndReplaceMedia(clipId, added, "Enhance speech");
    else session.replaceClipMedia([clipId], added, "Enhance speech");
    set({ kind: "idle" });
    useProject.setState({ notice: `Speech enhanced: the clip now plays ${file.name}` });
    return true;
  } catch (e) {
    set({ kind: "error", clip: clipId, message: `Could not enhance the speech: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
