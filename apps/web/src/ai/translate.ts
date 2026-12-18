import type { MtMessage, MtRequest } from "./translate-protocol";
import { aiStart } from "../platform/gate";

export type MtProgress = { stage: "loading"; step: number; loaded: number; total: number } | { stage: "translating"; done: number; total: number };

export class MtCancelledError extends Error {}

type WorkerLike = Pick<Worker, "postMessage" | "terminate"> & { onmessage: ((e: MessageEvent<MtMessage>) => void) | null; onerror: ((e: ErrorEvent) => void) | null };

let makeWorker: () => WorkerLike = () => new Worker(new URL("./translate.worker.ts", import.meta.url), { type: "module" }) as WorkerLike;

/** Loaded models stay in this worker between runs; cancelling throws them away. */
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
export function setMtWorkerFactory(f: () => WorkerLike): void {
  makeWorker = f;
  worker = null;
  stopIdle();
}

/** Translate each text along the route; the result has one entry per input, in order. */
export function translateTexts(req: Omit<MtRequest, "type">, onProgress?: (p: MtProgress) => void, signal?: AbortSignal): Promise<string[]> {
  if (busy) return Promise.reject(new Error("a translation is already running"));
  const blocked = aiStart("translate");
  if (blocked) return Promise.reject(new Error(blocked));
  if (signal?.aborted) return Promise.reject(new MtCancelledError("cancelled"));
  busy = true;
  stopIdle();
  const w = (worker ??= makeWorker());
  return new Promise<string[]>((resolve, reject) => {
    const finish = (err: Error | null, texts?: string[]) => {
      busy = false;
      w.onmessage = null;
      w.onerror = null;
      signal?.removeEventListener("abort", abort);
      if (worker === w) releaseLater(w);
      if (err) reject(err);
      else resolve(texts ?? []);
    };
    const kill = () => {
      w.terminate();
      if (worker === w) worker = null;
    };
    const abort = () => {
      kill();
      finish(new MtCancelledError("cancelled"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    w.onerror = (e) => {
      kill();
      finish(new Error(e.message || "the translation model stopped"));
    };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === "loading") onProgress?.({ stage: "loading", step: m.step, loaded: m.loaded, total: m.total });
      else if (m.type === "progress") onProgress?.({ stage: "translating", done: m.done, total: m.total });
      else if (m.type === "done") {
        if (m.texts.length !== req.texts.length) finish(new Error("the translation came back incomplete"));
        else finish(null, m.texts);
      } else if (m.type === "error") {
        kill();
        finish(new Error(m.message));
      }
    };
    const msg: MtRequest = { type: "run", ...req };
    w.postMessage(msg);
  });
}
