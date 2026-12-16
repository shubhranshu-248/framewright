import type { ProjectView } from "@framewright/engine-wasm";
import { lutFor, type LutData } from "../player/luts";
import { spectraFor } from "../player/spectrum";
import { isSequenceMedia } from "../player/compound";
import { formatInfo } from "./formats";
import { ExportCancelledError, premixSound, type ExportOptions, type ExportResult, type ExportSource } from "./render";
import type { FromWorker, StartExport, ToWorker } from "./background-protocol";

export interface WorkerLike {
  postMessage(m: ToWorker, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

let makeWorker: () => WorkerLike = () => new Worker(new URL("./export.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;

/** Tests swap in a stand-in worker. */
export function setExportWorker(make: () => WorkerLike): void {
  makeWorker = make;
}

/** Thrown when the worker could not start the job; the page can render it itself instead. */
export class BackgroundUnavailable extends Error {
  override name = "BackgroundUnavailable";
}

/**
 * Whether this job can render in the background. Animated pictures, PNG
 * sequences and FLAC stay on the page (they are short or audio-only);
 * everything else needs workers that can draw (OffscreenCanvas).
 */
export function canExportInBackground(format: ExportOptions["format"]): boolean {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return false;
  const c = formatInfo(format ?? "mp4-h264").container;
  return c !== "gif" && c !== "webp" && c !== "zip" && c !== "flac";
}

/** The files, LUTs and visualiser data a render of `view` reads. */
async function inputsFor(view: ProjectView, source: ExportSource): Promise<Pick<StartExport, "sources" | "luts" | "spectra">> {
  const sources: StartExport["sources"] = {};
  await Promise.all(
    view.media
      .filter((m) => !isSequenceMedia(m))
      .map(async (m) => {
        const s = await source(m.fingerprint);
        if (s) sources[m.fingerprint] = s;
      }),
  );
  const luts: Record<string, LutData> = {};
  for (const l of view.luts ?? []) {
    const d = lutFor(l.id);
    if (d) luts[l.id] = d;
  }
  return { sources, luts, spectra: await spectraFor(view) };
}

/**
 * Render `view` in a worker. The sound is mixed here first (the audio
 * engine only exists on the page), then decoding, compositing and encoding
 * run in the worker. Throws BackgroundUnavailable when the worker fails
 * before writing anything, so the caller can fall back to the page.
 */
export async function exportInBackground(
  view: ProjectView,
  source: ExportSource,
  opts: Omit<ExportOptions, "writable" | "premixed"> & { handle?: FileSystemFileHandle },
): Promise<ExportResult> {
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelledError("export cancelled");
  };
  const hasAudio = formatInfo(opts.format ?? "mp4-h264").audio.length > 0;
  if (hasAudio) opts.onProgress?.(0, "Mixing sound");
  const premixed = hasAudio ? await premixSound(view, source, opts) : null;
  check();
  opts.onProgress?.(0, "Preparing");
  const inputs = await inputsFor(view, source);
  check();
  const worker = makeWorker();
  return new Promise<ExportResult>((resolve, reject) => {
    const stop = () => worker.postMessage({ type: "cancel" });
    opts.signal?.addEventListener("abort", stop, { once: true });
    const finish = () => {
      opts.signal?.removeEventListener("abort", stop);
      worker.terminate();
    };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress") opts.onProgress?.(m.fraction, m.note);
      else if (m.type === "done") {
        finish();
        resolve(m.result);
      } else {
        finish();
        if (m.cancelled) reject(new ExportCancelledError("export cancelled"));
        else if (m.early) reject(new BackgroundUnavailable(m.message));
        else reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      finish();
      reject(new BackgroundUnavailable(e.message || "the export worker stopped"));
    };
    const { quality, targetBytes, format, size, range, loudness, fileName } = opts;
    const job: StartExport = {
      type: "start",
      view,
      ...inputs,
      premixed: premixed && { ...premixed, channels: premixed.channels.map((c) => c.slice()) },
      opts: { quality, ...(targetBytes ? { targetBytes } : {}), ...(format ? { format } : {}), ...(size ? { size } : {}), ...(range ? { range } : {}), ...(loudness !== undefined ? { loudness } : {}), ...(fileName ? { fileName } : {}) },
      ...(opts.handle ? { handle: opts.handle } : {}),
    };
    // Hand the mixed sound over rather than copying it again.
    worker.postMessage(job, job.premixed?.channels.map((c) => c.buffer as ArrayBuffer) ?? []);
  });
}
