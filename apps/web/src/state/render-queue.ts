import { create } from "zustand";
import type { ExportQuality, ExportResult } from "../export/render";
import { formatInfo, withExtension, type ExportFormat } from "../export/formats";
import { useProject } from "./project";
import { exportSource } from "./media-files";

/**
 * Render queue (8.11): exports wait their turn and run one after another,
 * so one press can make the YouTube master, a vertical cut and a GIF. The
 * queue outlives page switches; each job renders the timeline as it is when
 * its turn comes.
 */

export interface JobSettings {
  quality: ExportQuality;
  format: ExportFormat;
  size: { width: number; height: number };
  fileName: string;
  range?: { from: number; to: number };
  loudness?: number;
}

export type JobState =
  | { state: "queued" }
  | { state: "running"; progress: number; note: string; started: number }
  | { state: "done"; result: ExportResult; ms: number; url: string | null }
  | { state: "failed"; reason: string }
  | { state: "cancelled" };

export type QueueJob = { id: number; name: string; label: string; settings: JobSettings; handle: FileSystemFileHandle | null } & JobState;

interface Queue {
  jobs: QueueJob[];
  abort: AbortController | null;
}

export const useRenderQueue = create<Queue>(() => ({ jobs: [], abort: null }));

let nextId = 1;

type SavePicker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;

/** A short description of a job, for the list. */
export function jobLabel(s: JobSettings, tc: (secs: number) => string): string {
  const fmt = formatInfo(s.format);
  const size = fmt.video ? `, ${s.size.width}×${s.size.height}` : "";
  const range = s.range ? `, ${tc(s.range.from)} to ${tc(s.range.to)}` : "";
  return `${fmt.label}${size}${range}`;
}

/** The first job waiting its turn, unless one is running. */
export function nextJob(jobs: readonly QueueJob[]): QueueJob | null {
  if (jobs.some((j) => j.state === "running")) return null;
  return jobs.find((j) => j.state === "queued") ?? null;
}

function patch(id: number, p: Partial<QueueJob> & JobState): void {
  useRenderQueue.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? ({ ...j, ...p } as QueueJob) : j)) }));
}

/**
 * Add an export to the queue. Where the browser can save straight to disk,
 * the file is chosen now (while the click still counts as the user's);
 * otherwise a download link appears when it is done. Returns the job id, or
 * null if the user closed the save dialog.
 */
export async function queueExport(settings: JobSettings, label: string, start: boolean): Promise<number | null> {
  const fmt = formatInfo(settings.format);
  const name = withExtension(settings.fileName, settings.format);
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  let handle: FileSystemFileHandle | null = null;
  if (picker) {
    try {
      handle = await picker({ suggestedName: name, types: [{ description: fmt.label, accept: { [fmt.mime]: [`.${fmt.ext}`] } }] });
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      handle = null;
    }
  }
  const id = nextId++;
  useRenderQueue.setState((s) => ({ jobs: [...s.jobs, { id, name, label, settings, handle, state: "queued" }] }));
  if (start) void runQueue();
  return id;
}

let running = false;

/** Run waiting jobs one after another until none is left or one is cancelled. */
export async function runQueue(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const job = nextJob(useRenderQueue.getState().jobs);
      if (!job) break;
      const session = useProject.getState().session;
      if (!session) break;
      const abort = new AbortController();
      const started = performance.now();
      useRenderQueue.setState({ abort });
      patch(job.id, { state: "running", progress: 0, note: "Starting", started });
      try {
        const writable = job.handle ? await job.handle.createWritable() : undefined;
        const { exportTimeline } = await import("../export/render");
        const { quality, format, size, range, loudness, fileName } = job.settings;
        const result = await exportTimeline(session.view(), exportSource, {
          quality,
          format,
          size,
          fileName,
          ...(range ? { range } : {}),
          ...(loudness !== undefined ? { loudness } : {}),
          ...(writable ? { writable: writable as unknown as WritableStream } : {}),
          signal: abort.signal,
          onProgress: (progress, note) => patch(job.id, { state: "running", progress, note, started }),
        });
        const url = result.blob ? URL.createObjectURL(result.blob) : null;
        patch(job.id, { state: "done", result, ms: performance.now() - started, url });
      } catch (e) {
        const err = e as Error;
        if (err.name === "ExportCancelledError") {
          patch(job.id, { state: "cancelled" });
          break;
        }
        patch(job.id, { state: "failed", reason: err.message || String(e) });
      } finally {
        useRenderQueue.setState({ abort: null });
      }
    }
  } finally {
    running = false;
  }
}

/** Stop the running job; jobs after it wait until the queue is started again. */
export function cancelRunning(): void {
  useRenderQueue.getState().abort?.abort();
}

/** Take a job that is not running off the list. */
export function removeJob(id: number): void {
  useRenderQueue.setState((s) => ({
    jobs: s.jobs.filter((j) => {
      if (j.id !== id || j.state === "running") return true;
      if (j.state === "done" && j.url) URL.revokeObjectURL(j.url);
      return false;
    }),
  }));
}

/** Clear finished, failed and cancelled jobs. */
export function clearFinished(): void {
  for (const j of useRenderQueue.getState().jobs) if (j.state !== "queued" && j.state !== "running") removeJob(j.id);
}
