import type { AsrMessage, AsrRequest, AsrWord } from "./asr-protocol";
import { aiStart } from "../platform/gate";

export type AsrProgress =
  | { stage: "loading"; loaded: number; total: number }
  | { stage: "listening"; done: number; total: number; words: AsrWord[] };

export class AsrCancelledError extends Error {}

type WorkerLike = Pick<Worker, "postMessage" | "terminate"> & { onmessage: ((e: MessageEvent<AsrMessage>) => void) | null; onerror: ((e: ErrorEvent) => void) | null };

let makeWorker: () => WorkerLike = () => new Worker(new URL("./asr.worker.ts", import.meta.url), { type: "module" }) as WorkerLike;

/** The loaded model stays in this worker between runs; cancelling throws it away. */
let worker: WorkerLike | null = null;
let busy = false;
/** A model left loaded holds hundreds of MB (GPU memory too): let it go after a quiet minute. */
const IDLE_MS = 60_000;
let idle: ReturnType<typeof setTimeout> | null = null;

function stopIdle(): void {
  if (idle) clearTimeout(idle);
  idle = null;
}

function releaseLater(w: WorkerLike): void {
  stopIdle();
  idle = setTimeout(() => {
    idle = null;
    if (worker === w && !busy) {
      w.terminate();
      worker = null;
    }
  }, IDLE_MS);
}

/** Tests swap in a fake worker; any worker kept from before is let go. */
export function setAsrWorkerFactory(f: () => WorkerLike): void {
  makeWorker = f;
  worker = null;
  stopIdle();
}

/**
 * Listen to 16 kHz mono audio and return every word with its time. Progress
 * arrives through `onProgress`; aborting `signal` stops the work at once
 * (the worker is terminated, so the GPU is freed too).
 */
export function transcribe(req: Omit<AsrRequest, "type">, onProgress?: (p: AsrProgress) => void, signal?: AbortSignal): Promise<AsrWord[]> {
  if (busy) return Promise.reject(new Error("captions are already being made"));
  const blocked = aiStart("captions");
  if (blocked) return Promise.reject(new Error(blocked));
  if (signal?.aborted) return Promise.reject(new AsrCancelledError("cancelled"));
  busy = true;
  stopIdle();
  const w = (worker ??= makeWorker());
  const words: AsrWord[] = [];
  return new Promise<AsrWord[]>((resolve, reject) => {
    const finish = (err: Error | null) => {
      busy = false;
      w.onmessage = null;
      w.onerror = null;
      signal?.removeEventListener("abort", abort);
      if (worker === w) releaseLater(w);
      if (err) reject(err);
      else resolve(words);
    };
    const kill = () => {
      w.terminate();
      if (worker === w) worker = null;
    };
    const abort = () => {
      kill();
      finish(new AsrCancelledError("cancelled"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    w.onerror = (e) => {
      kill();
      finish(new Error(e.message || "the speech model stopped"));
    };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === "loading") onProgress?.({ stage: "loading", loaded: m.loaded, total: m.total });
      else if (m.type === "ready") onProgress?.({ stage: "listening", done: 0, total: req.windows.length, words: [] });
      else if (m.type === "words") {
        words.push(...m.words);
        onProgress?.({ stage: "listening", done: m.done, total: m.total, words: m.words });
      } else if (m.type === "done") finish(null);
      else if (m.type === "error") {
        // A failed load or run may leave the model half set up; start clean next time.
        kill();
        finish(new Error(m.message));
      }
    };
    const msg: AsrRequest = { type: "run", ...req };
    w.postMessage(msg, [msg.audio.buffer as ArrayBuffer]);
  });
}
