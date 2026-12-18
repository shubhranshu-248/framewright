import { flicksToSeconds, type ClipView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { matteDeviceFor, detectHardware, STEMS_MODEL } from "../ai/models";
import { SerialWorker } from "../ai/serial-worker";
import type { StemKeep, StemsMessage } from "../ai/stems-protocol";
import { clipSpan } from "./mattes";
import { exportSource } from "./media-files";
import { useProject } from "./project";
import { aiStart } from "../platform/gate";

/**
 * Voice and music separation (ADR-019): keep only the voice of a clip
 * (drop the music and noise under it) or only the music (drop the voice),
 * worked out on this device by HT-Demucs. Like Enhance speech, the result
 * is a new FLAC in the media pool that the clip plays; the original file is
 * untouched and Undo swaps it back. Only the clip's own part of the file is
 * worked on; the rest of the new file is silence.
 */

export type SeparateStage =
  | { kind: "idle" }
  | { kind: "working"; clip: string; keep: StemKeep; progress: number; note: string }
  | { kind: "error"; clip: string; message: string };

export const useSeparate = create<{ stage: SeparateStage }>(() => ({ stage: { kind: "idle" } }));

const RATE = STEMS_MODEL.rate;

const worker = new SerialWorker<StemsMessage>(() => new Worker(new URL("../ai/stems.worker.ts", import.meta.url), { type: "module" }));

/** Part of a file's sound as stereo at 44.1 kHz (mono is copied to both sides). */
async function decodeStereo(blob: Blob, from: number, to: number): Promise<[Float32Array, Float32Array]> {
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
    const rate = track.sampleRate;
    const n = Math.max(1, Math.ceil((to - from) * rate));
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    for await (const b of new AudioBufferSink(track).buffers(from, to)) {
      const at = Math.round((b.timestamp - from) * rate);
      const l = b.buffer.getChannelData(0);
      const r = b.buffer.getChannelData(Math.min(1, b.buffer.numberOfChannels - 1));
      for (let i = 0; i < l.length; i++) {
        const k = at + i;
        if (k >= 0 && k < n) {
          L[k] = l[i]!;
          R[k] = r[i]!;
        }
      }
    }
    if (rate === RATE) return [L, R];
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((n * RATE) / rate)), RATE);
    const buf = ctx.createBuffer(2, n, rate);
    buf.copyToChannel(L, 0);
    buf.copyToChannel(R, 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    const out = await ctx.startRendering();
    return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
  } finally {
    input.dispose();
  }
}

function runModel(clipId: string, keep: StemKeep, left: Float32Array, right: Float32Array, onStage: (progress: number, note: string) => void): Promise<[Float32Array, Float32Array]> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const device = matteDeviceFor(await detectHardware());
      const ok = await worker.run(clipId, {
        request: { type: "run", device, keep, left, right },
        onMessage: (m) => {
          if (m.type === "loading") onStage(0.05 * (m.loaded / Math.max(1, m.total)), `Downloading the separation model (${Math.round((100 * m.loaded) / Math.max(1, m.total))}%)`);
          if (m.type === "ready") onStage(0.05, "Separating");
          if (m.type === "progress") onStage(0.05 + 0.85 * (m.done / m.total), `Separating (part ${Math.min(m.done + 1, m.total)} of ${m.total})`);
          if (m.type === "done") resolve([m.left, m.right]);
          if (m.type === "error") reject(new Error(m.message));
          return m.type === "done" || m.type === "error";
        },
        onError: (message) => reject(new Error(message)),
      });
      if (!ok) reject(new Error("stopped"));
    })().catch(reject);
  });
}

/** Keep only the voice, or only the music, of a clip. Returns true when the clip was changed. */
export async function separateSound(clipId: string, keep: StemKeep): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session || useSeparate.getState().stage.kind === "working") return false;
  const view = session.view();
  const clip: ClipView | undefined = view.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  const media = clip && view.media.find((m) => m.id === clip.media);
  if (!clip || !media || !media.hasAudio) return false;
  const set = (stage: SeparateStage) => useSeparate.setState({ stage });
  const blocked = aiStart("stems");
  if (blocked) {
    set({ kind: "error", clip: clipId, message: blocked });
    return false;
  }
  const working = (progress: number, note: string) => set({ kind: "working", clip: clipId, keep, progress, note });
  working(0, "Reading the sound");
  try {
    const src = await exportSource(media.fingerprint);
    if (!src || src.proxy) throw new Error("the original file is offline; relink it first");
    const total = flicksToSeconds(media.duration);
    const [from, to] = clipSpan(clip, total);
    const [l, r] = await decodeStereo(src.blob, from, to);
    const [L, R] = await runModel(clipId, keep, l, r, working);
    working(0.92, "Saving");
    // As long as the media, so every clip range that fits the original fits this too.
    const length = Math.ceil(total * RATE);
    const at = Math.round(from * RATE);
    const fullL = new Float32Array(length);
    const fullR = new Float32Array(length);
    fullL.set(L.subarray(0, Math.max(0, length - at)), at);
    fullR.set(R.subarray(0, Math.max(0, length - at)), at);
    const { encodeFlac } = await import("../export/flac");
    const base = media.name.replace(/\.[^.]+$/, "");
    const label = keep === "voice" ? "voice only" : "music only";
    const { keepFile } = await import("./keep");
    const { file, handle } = await keepFile("separated", `${base} (${label}).flac`, new Blob([encodeFlac([fullL, fullR], RATE, 24)]), "audio/flac");
    const { importFiles } = await import("./import");
    const got = await importFiles([file], [handle]);
    const added = got.added[0];
    if (!added) throw new Error(got.failed[0]?.reason ?? "the separated sound could not be added");
    const now = session.view();
    if (!now.tracks.some((t) => t.clips.some((c) => c.id === clipId))) throw new Error("the clip was removed while its sound was being separated");
    const undo = keep === "voice" ? "Keep voice only" : "Keep music only";
    const isVideo = now.tracks.find((t) => t.clips.some((c) => c.id === clipId))?.kind === "video" && media.hasVideo;
    if (isVideo) session.detachAndReplaceMedia(clipId, added, undo);
    else session.replaceClipMedia([clipId], added, undo);
    set({ kind: "idle" });
    useProject.setState({ notice: `${keep === "voice" ? "Voice kept" : "Music kept"}: the clip now plays ${file.name}` });
    return true;
  } catch (e) {
    if (e instanceof Error && e.message === "stopped") {
      set({ kind: "idle" });
      return false;
    }
    set({ kind: "error", clip: clipId, message: `Could not separate the sound: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}

/** Stop a running separation. */
export function cancelSeparate(clipId: string): void {
  worker.cancel(clipId);
}
