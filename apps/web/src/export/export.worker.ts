/// <reference lib="webworker" />
import { setPictureLoader } from "../player/pictures";
import { setLutLoader } from "../player/luts";
import { seedSpectra } from "../player/spectrum";
import { ExportCancelledError, exportTimeline } from "./render";
import { loadWorkerFonts } from "./worker-fonts";
import type { FromWorker, StartExport, ToWorker } from "./background-protocol";

/**
 * Export in the background: decoding, compositing and encoding run here, so
 * the editor stays smooth while a long render runs and the render no longer
 * slows down when its tab is hidden. The page mixes the sound first and
 * hands over the files, LUTs and visualiser data this render needs.
 */
const abort = new AbortController();
const post = (m: FromWorker) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

async function run(job: StartExport): Promise<void> {
  let started = false;
  try {
    await loadWorkerFonts();
    setPictureLoader((fp) => job.sources[fp]?.blob ?? null);
    setLutLoader((id) => job.luts[id] ?? null);
    seedSpectra(job.spectra);
    const writable = job.handle ? await job.handle.createWritable() : undefined;
    const result = await exportTimeline(job.view, async (fp) => job.sources[fp] ?? null, {
      ...job.opts,
      premixed: job.premixed,
      ...(writable ? { writable: writable as unknown as WritableStream } : {}),
      signal: abort.signal,
      onProgress: (fraction, note) => {
        if (fraction > 0) started = true;
        post({ type: "progress", fraction, note });
      },
    });
    post({ type: "done", result });
  } catch (e) {
    const err = e as Error;
    post({ type: "error", message: err.message || String(e), cancelled: err instanceof ExportCancelledError || err.name === "ExportCancelledError", early: !started });
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  if (e.data.type === "cancel") abort.abort();
  else void run(e.data);
};
