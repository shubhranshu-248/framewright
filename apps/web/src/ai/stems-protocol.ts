import type { AsrDevice } from "./models";

/** What to keep: the voice (vocals stem) or everything else (drums, bass and other). */
export type StemKeep = "voice" | "music";

export interface StemsRequest {
  type: "run";
  device: AsrDevice;
  keep: StemKeep;
  /** Stereo sound at 44.1 kHz (transferred). */
  left: Float32Array;
  right: Float32Array;
}

export type StemsMessage =
  | { type: "loading"; loaded: number; total: number }
  | { type: "ready"; segments: number }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; left: Float32Array; right: Float32Array }
  | { type: "error"; message: string };
