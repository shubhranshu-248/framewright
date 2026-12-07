/**
 * Host-side API for the export worker.
 *
 * Creates the worker, sends the export config, and collects progress
 * and results. Used by the spike page and by the benchmark harness.
 */

import type {
  ExportConfig,
  ExportResult,
  ExportWorkerMessage,
  ExportWorkerEvent,
} from "./export-worker.js";

export type { ExportConfig, ExportResult };

export interface ExportCallbacks {
  onProgress?: (framesEncoded: number, totalFrames: number, elapsedMs: number) => void;
  onError?: (message: string) => void;
}

export interface ExportHandle {
  /** Start the export. Returns the result when complete. */
  start(config: ExportConfig): Promise<ExportResult>;
  /** Abort the export. */
  abort(): void;
}

/**
 * Create an export worker.
 *
 * @param workerUrl — URL to the export worker script.
 * @param callbacks — progress and error callbacks.
 */
export function createExportWorker(
  workerUrl: string | URL,
  callbacks?: ExportCallbacks,
): ExportHandle {
  const worker = new Worker(workerUrl, { type: "module" });

  let currentResolve: ((result: ExportResult) => void) | null = null;
  let currentReject: ((error: Error) => void) | null = null;

  worker.onmessage = (e: MessageEvent<ExportWorkerEvent>) => {
    const event = e.data;

    switch (event.type) {
      case "progress":
        callbacks?.onProgress?.(
          event.framesEncoded,
          event.totalFrames,
          event.elapsedMs,
        );
        break;

      case "done":
        currentResolve?.(event);
        currentResolve = null;
        currentReject = null;
        break;

      case "error":
        callbacks?.onError?.(event.message);
        break;
    }
  };

  worker.onerror = (e: ErrorEvent) => {
    currentReject?.(new Error(`Export worker error: ${e.message}`));
    currentResolve = null;
    currentReject = null;
  };

  return {
    start(config: ExportConfig): Promise<ExportResult> {
      return new Promise<ExportResult>((resolve, reject) => {
        currentResolve = resolve;
        currentReject = reject;

        const msg: ExportWorkerMessage = { type: "start", config };
        worker.postMessage(msg);
      });
    },

    abort(): void {
      const msg: ExportWorkerMessage = { type: "abort" };
      worker.postMessage(msg);
      worker.terminate();
      currentReject?.(new Error("Export aborted"));
      currentResolve = null;
      currentReject = null;
    },
  };
}
