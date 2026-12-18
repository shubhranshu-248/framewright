import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { create } from "zustand";
import type { TtsVoice } from "../ai/models";
import { SerialWorker } from "../ai/serial-worker";
import type { TtsMessage } from "../ai/tts-protocol";
import { useProject } from "./project";
import { freeAudioTrack } from "./voiceover";
import { aiStart } from "../platform/gate";

/**
 * AI voice-over from typed text (ADR-020). The speech is made on this
 * device, saved as a FLAC in the media pool and placed at the playhead on a
 * free audio track, like a recorded take.
 */

export type TtsStage = { kind: "idle" } | { kind: "working"; progress: number; note: string } | { kind: "error"; message: string };

export const useTts = create<{ stage: TtsStage }>(() => ({ stage: { kind: "idle" } }));

const worker = new SerialWorker<TtsMessage>(() => new Worker(new URL("../ai/tts.worker.ts", import.meta.url), { type: "module" }));

function synthesize(text: string, voice: TtsVoice, speed: number, onStage: (progress: number, note: string) => void): Promise<{ audio: Float32Array; rate: number }> {
  return new Promise((resolve, reject) => {
    void worker
      .run("tts", {
        request: { type: "run", text, voice, speed },
        onMessage: (m) => {
          if (m.type === "loading") onStage(0.1 * (m.loaded / Math.max(1, m.total)), `Downloading the ${m.what} (${m.total > m.loaded ? `${Math.round((100 * m.loaded) / m.total)}%` : `${(m.loaded / 1e6).toFixed(1)} MB`})`);
          if (m.type === "progress") onStage(0.1 + 0.8 * (m.done / m.total), `Speaking sentence ${m.done} of ${m.total}`);
          if (m.type === "done") resolve({ audio: m.audio, rate: m.rate });
          if (m.type === "error") reject(new Error(m.message));
          return m.type === "done" || m.type === "error";
        },
        onError: (message) => reject(new Error(message)),
      })
      .then((ok) => {
        if (!ok) reject(new Error("stopped"));
      });
  });
}

/** A short media name from the first words of the text. */
export function voiceoverName(text: string, voice: string): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ").slice(0, 6).join(" ").replace(/[\\/:*?"<>|]/g, "");
  return `${words.length > 40 ? words.slice(0, 40).trimEnd() + "…" : words || "Voice-over"} (${voice}).flac`;
}

/** Speak `text` and place it at `at` seconds. Returns the new clip's id, or null. */
export async function createVoiceover(text: string, voice: TtsVoice, speed: number, at: number): Promise<string | null> {
  const session = useProject.getState().session;
  if (!session || useTts.getState().stage.kind === "working") return null;
  const set = (stage: TtsStage) => useTts.setState({ stage });
  const blocked = aiStart("voiceover");
  if (blocked) {
    set({ kind: "error", message: blocked });
    return null;
  }
  set({ kind: "working", progress: 0, note: "Starting" });
  try {
    const { audio, rate } = await synthesize(text, voice, speed, (progress, note) => set({ kind: "working", progress, note }));
    set({ kind: "working", progress: 0.95, note: "Saving" });
    const { encodeFlac } = await import("../export/flac");
    const { keepFile } = await import("./keep");
    const name = voiceoverName(text, voice);
    const { file, handle } = await keepFile("voiceovers", name, new Blob([encodeFlac([audio], rate, 24)]), "audio/flac");
    const { importFiles } = await import("./import");
    const out = await importFiles([file], [handle]);
    const media = out.added[0];
    if (!media) throw new Error(out.failed[0]?.reason ?? "the speech could not be added");
    const view = session.view();
    const m = view.media.find((x) => x.id === media)!;
    const track = freeAudioTrack(view, at, flicksToSeconds(m.duration)) ?? session.addNextTrack("audio");
    const clip = session.insertClip(track, media, secondsToFlicks(at), 0, m.duration);
    set({ kind: "idle" });
    useProject.setState({ notice: `Added a ${flicksToSeconds(m.duration).toFixed(1)} s voice-over at the playhead` });
    return clip;
  } catch (e) {
    if (e instanceof Error && e.message === "stopped") set({ kind: "idle" });
    else set({ kind: "error", message: `Could not make the voice-over: ${e instanceof Error ? e.message : String(e)}` });
    return null;
  }
}

export function cancelVoiceover(): void {
  worker.cancel("tts");
}
