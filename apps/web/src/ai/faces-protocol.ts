import type { AsrDevice } from "./models";

export interface FacesRequest {
  type: "run";
  device: AsrDevice;
  file: Blob;
  from: number;
  to: number;
  /** OPFS name under faces/ (without .json). */
  pack: string;
}

/**
 * Faces found every 1/fps s from `from`: per sample, boxes as [x, y, w, h]
 * fractions of the picture (0..1, y down), flattened.
 */
export interface FaceTrack {
  version: 1;
  /** Picture width / height, to place the boxes in a fitted frame. */
  aspect: number;
  fps: number;
  from: number;
  frames: number[][];
}

export type FacesMessage =
  | { type: "loading"; loaded: number; total: number }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; track: FaceTrack }
  | { type: "error"; message: string };
