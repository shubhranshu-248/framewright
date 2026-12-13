import type { MtStep } from "./translate-models";

export interface MtRequest {
  type: "run";
  /** Models to run one after the other (a pair, or two through English). */
  route: MtStep[];
  /** One entry per caption, plain text on one line. */
  texts: string[];
}

export type MtMessage =
  | { type: "loading"; step: number; loaded: number; total: number }
  | { type: "progress"; done: number; total: number }
  | { type: "done"; texts: string[] }
  | { type: "error"; message: string };
