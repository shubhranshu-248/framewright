import { create } from "zustand";
import { secondsToFlicks, flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { player, usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { encodeWav, joinChunks } from "./wav";

/**
 * Voice-over recording (8.13): the timeline plays from the playhead while
 * the microphone records; on stop the take is saved as a WAV in the
 * browser's private storage (so it reopens after a reload), imported, and
 * placed on an audio track where the recording began.
 */
interface Voiceover {
  state: "idle" | "starting" | "recording" | "saving";
  /** Timeline seconds where the take starts. */
  at: number;
  /** Seconds recorded so far. */
  elapsed: number;
  /** Input level 0..1 for the meter. */
  level: number;
  device: string;
}

export const useVoiceover = create<Voiceover>(() => ({ state: "idle", at: 0, elapsed: 0, level: 0, device: "" }));

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0];
    if (ch && ch.length) this.port.postMessage(ch.map((c) => c.slice()));
    return true;
  }
}
registerProcessor("fw-tap", Tap);
`;

let take: {
  ctx: AudioContext;
  stream: MediaStream;
  node: AudioWorkletNode;
  chunks: Float32Array[][];
  timer: number;
} | null = null;

/** Microphones the browser will name (names appear once access was granted). */
export async function microphones(): Promise<MediaDeviceInfo[]> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
  return all.filter((d) => d.kind === "audioinput");
}

export async function startVoiceover(): Promise<void> {
  if (useVoiceover.getState().state !== "idle") return;
  const session = useProject.getState().session;
  if (!session) return;
  useVoiceover.setState({ state: "starting", elapsed: 0, level: 0 });
  try {
    const device = useVoiceover.getState().device;
    // Raw input: no echo cancelling or levelling, which colour a voice.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: device ? { exact: device } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(ctx, "fw-tap", { numberOfOutputs: 0 });
    const chunks: Float32Array[][] = [];
    // The worklet posts every 128 samples; hold the peak and hand the meter
    // a value 20 times a second rather than re-rendering on every block.
    let peak = 0;
    let shown = 0;
    let last = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array[]>) => {
      chunks.push(e.data);
      for (const s of e.data[0] ?? []) peak = Math.max(peak, Math.abs(s));
      const now = performance.now();
      if (now - last < 50) return;
      last = now;
      shown = Math.max(peak, shown * 0.7);
      peak = 0;
      useVoiceover.setState({ level: shown });
    };
    ctx.createMediaStreamSource(stream).connect(node);
    const p = player();
    const at = usePlayback.getState().t;
    const started = performance.now();
    const timer = window.setInterval(() => useVoiceover.setState({ elapsed: (performance.now() - started) / 1000 }), 100);
    take = { ctx, stream, node, chunks, timer };
    useVoiceover.setState({ state: "recording", at });
    p?.play();
  } catch (e) {
    useVoiceover.setState({ state: "idle" });
    useProject.setState({ notice: `Could not record: ${e instanceof Error ? e.message : String(e)}` });
  }
}

export async function stopVoiceover(): Promise<string | null> {
  const t = take;
  if (!t || useVoiceover.getState().state !== "recording") return null;
  take = null;
  useVoiceover.setState({ state: "saving", level: 0 });
  player()?.pause();
  window.clearInterval(t.timer);
  t.node.port.onmessage = null;
  t.stream.getTracks().forEach((x) => x.stop());
  const rate = t.ctx.sampleRate;
  await t.ctx.close();
  try {
    const n = Math.max(1, ...t.chunks.map((c) => c.length));
    const channels = Array.from({ length: Math.min(2, n) }, (_, c) => joinChunks(t.chunks.map((chunk) => chunk[c] ?? chunk[0]!)));
    if ((channels[0]?.length ?? 0) < rate * 0.2) throw new Error("the take was too short");
    const session = useProject.getState().session;
    if (!session) return null;
    const count = session.view().media.filter((m) => m.name.startsWith("Voice-over ")).length + 1;
    const name = `Voice-over ${count}.wav`;
    const blob = encodeWav(channels, rate);
    const { file, handle } = await keep(name, blob);
    const { importFiles } = await import("./import");
    const out = await importFiles([file], [handle]);
    const media = out.added[0];
    if (!media) throw new Error(out.failed[0]?.reason ?? "the recording could not be read");
    const view = session.view();
    const m = view.media.find((x) => x.id === media)!;
    const at = useVoiceover.getState().at;
    const track = freeAudioTrack(view, at, flicksToSeconds(m.duration)) ?? session.addNextTrack("audio");
    const clip = session.insertClip(track, media, secondsToFlicks(at), 0, m.duration);
    useProject.setState({ notice: `Recorded ${name} (${flicksToSeconds(m.duration).toFixed(1)} s)` });
    return clip;
  } catch (e) {
    useProject.setState({ notice: `Could not keep the recording: ${e instanceof Error ? e.message : String(e)}` });
    return null;
  } finally {
    useVoiceover.setState({ state: "idle", elapsed: 0 });
  }
}

/** The first unlocked audio track with nothing between `at` and `at + secs`. */
export function freeAudioTrack(view: ProjectView, at: number, secs: number): string | null {
  const s = secondsToFlicks(at);
  const e = secondsToFlicks(at + secs);
  const t = view.tracks.find((x) => x.kind === "audio" && !(x as { locked?: boolean }).locked && x.clips.every((c) => c.start + c.duration <= s || c.start >= e));
  return t?.id ?? null;
}

/** Save the take in the browser's private storage, so it reopens after a reload. */
async function keep(name: string, blob: Blob): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  try {
    let dir = await navigator.storage.getDirectory();
    dir = await dir.getDirectoryHandle("recordings", { create: true });
    const handle = await dir.getFileHandle(`${Date.now()}-${name}`, { create: true });
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    const f = await handle.getFile();
    return { file: new File([f], name, { type: "audio/wav" }), handle };
  } catch {
    return { file: new File([blob], name, { type: "audio/wav" }), handle: null };
  }
}
