import type { TtsVoice } from "./models";

export interface TtsRequest {
  type: "run";
  text: string;
  voice: TtsVoice;
  /** 0.5 to 2; 1 is the voice's own pace. */
  speed: number;
}

export type TtsMessage =
  | { type: "loading"; what: string; loaded: number; total: number }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; audio: Float32Array; rate: number }
  | { type: "error"; message: string };
