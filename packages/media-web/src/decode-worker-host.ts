/**
 * Host-side API for the decode worker.
 *
 * Creates a Web Worker that runs decode-worker.ts, sends files to it,
 * and collects results. The spike page (apps/spike) uses this to test
 * decoding fixture clips.
 */

import type {
  DecodeWorkerCommand,
  DecodeWorkerEvent,
  DecodeResult,
} from "./types.js";

export interface DecodeWorkerCallbacks {
  onProgress?: (framesDecoded: number, totalFrames: number | null) => void;
  onFrame?: (index: number, timestampUs: number, decodeMs: number) => void;
  onError?: (message: string) => void;
}

export interface DecodeWorkerHandle {
  /** Send a file to decode. Returns the full result when done. */
  decode(
    fileData: ArrayBuffer,
    expectedFps: number,
    expectedFpsDen: number,
  ): Promise<DecodeResult>;
  /** Abort the current decode and terminate the worker. */
  abort(): void;
}

/**
 * Create a decode worker.
 *
 * @param workerUrl - URL to the decode worker script (or a blob URL).
 * @param callbacks - Optional callbacks for progress and per-frame events.
 */
export function createDecodeWorker(
  workerUrl: string | URL,
  callbacks?: DecodeWorkerCallbacks,
): DecodeWorkerHandle {
  const worker = new Worker(workerUrl, { type: "module" });

  let currentResolve: ((result: DecodeResult) => void) | null = null;
  let currentReject: ((error: Error) => void) | null = null;

  worker.onmessage = (e: MessageEvent<DecodeWorkerEvent>) => {
    const event = e.data;

    switch (event.type) {
      case "progress":
        callbacks?.onProgress?.(event.framesDecoded, event.totalFrames);
        break;

      case "frame":
        callbacks?.onFrame?.(event.index, event.timestampUs, event.decodeMs);
        break;

      case "done":
        currentResolve?.(event.result);
        currentResolve = null;
        currentReject = null;
        break;

      case "error":
        callbacks?.onError?.(event.message);
        // Don't reject — errors can be non-fatal (e.g. individual frame errors).
        // The "done" message carries the final result with all errors listed.
        break;
    }
  };

  worker.onerror = (e: ErrorEvent) => {
    currentReject?.(new Error(`Worker error: ${e.message}`));
    currentResolve = null;
    currentReject = null;
  };

  return {
    decode(
      fileData: ArrayBuffer,
      expectedFps: number,
      expectedFpsDen: number,
    ): Promise<DecodeResult> {
      return new Promise<DecodeResult>((resolve, reject) => {
        currentResolve = resolve;
        currentReject = reject;

        const cmd: DecodeWorkerCommand = {
          type: "decode",
          fileData,
          expectedFps,
          expectedFpsDen,
        };

        worker.postMessage(cmd, [fileData]);
      });
    },

    abort(): void {
      const cmd: DecodeWorkerCommand = { type: "abort" };
      worker.postMessage(cmd);
      worker.terminate();
      currentReject?.(new Error("Decode aborted"));
      currentResolve = null;
      currentReject = null;
    },
  };
}
