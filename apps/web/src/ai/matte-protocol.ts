import type { AsrDevice } from "./models";

export interface MatteRequest {
  type: "run";
  kind: "people" | "subject" | "object";
  /**
   * For "object": the click, 0..1 of the clip's picture as placed in the
   * frame, at media second `at`; `frameAspect` is the project's width over height.
   */
  point?: { x: number; y: number; at: number; frameAspect: number };
  device: AsrDevice;
  /** The media file. */
  file: Blob;
  /** Media seconds to work out, [from, to]. */
  from: number;
  to: number;
  /** OPFS file names under mattes/ for the pack and its index. */
  pack: string;
}

/** Where each frame's matte sits in the pack (offsets has count + 1 entries). */
export interface MatteIndex {
  version: 1;
  kind: "people" | "subject" | "object";
  fps: number;
  /** Media seconds of frame 0. */
  from: number;
  count: number;
  width: number;
  height: number;
  offsets: number[];
}

export type MatteMessage =
  | { type: "loading"; loaded: number; total: number }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; index: MatteIndex }
  | { type: "error"; message: string };
