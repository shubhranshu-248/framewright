import type { AsrDevice, AsrModelId } from "./models";

/** One recognised word, seconds from the start of the audio sent. */
export interface AsrWord {
  text: string;
  start: number;
  end: number;
}

export interface AsrRequest {
  type: "run";
  model: AsrModelId;
  device: AsrDevice;
  /** Mono, 16 kHz. */
  audio: Float32Array;
  /** Stretches to listen to, [from, to) in samples, each at most 30 s. */
  windows: [number, number][];
  /** Whisper language code, or "" to detect. */
  language: string;
  task: "transcribe" | "translate";
}

export type AsrMessage =
  | { type: "loading"; loaded: number; total: number }
  | { type: "ready"; device: AsrDevice }
  | { type: "words"; done: number; total: number; words: AsrWord[] }
  | { type: "done" }
  | { type: "error"; message: string };
