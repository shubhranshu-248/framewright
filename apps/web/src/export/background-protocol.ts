import type { ProjectView } from "@framewright/engine-wasm";
import type { LutData } from "../player/luts";
import type { Analysis } from "../player/spectrum";
import type { ExportOptions, ExportResult, Premixed } from "./render";

/** Everything the export worker needs: it cannot reach the open project, the audio engine or the page's caches. */
export interface StartExport {
  type: "start";
  view: ProjectView;
  /** Each media file the timeline uses, by fingerprint. */
  sources: Record<string, { blob: Blob; proxy: boolean }>;
  luts: Record<string, LutData>;
  spectra: Record<string, Analysis | null>;
  premixed: Premixed | null;
  /** Write straight into this file (the worker opens it); a Blob comes back when absent. */
  handle?: FileSystemFileHandle;
  opts: Pick<ExportOptions, "quality" | "targetBytes" | "format" | "size" | "range" | "loudness" | "fileName">;
}

export type ToWorker = StartExport | { type: "cancel" };

export type FromWorker =
  | { type: "progress"; fraction: number; note: string }
  | { type: "done"; result: ExportResult }
  /** `early`: nothing was written yet, so the page can render the job itself instead. */
  | { type: "error"; message: string; cancelled: boolean; early: boolean };
