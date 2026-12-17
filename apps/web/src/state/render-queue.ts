import { create } from "zustand";
import type { ExportQuality, ExportResult } from "../export/render";
import { formatInfo, withExtension, type ExportFormat } from "../export/formats";
import { useProject } from "./project";
import { exportView } from "./timelines";
import { exportSource } from "./media-files";
import type { Shape } from "../export/presets";
import type { ProjectView, TransformKey } from "@framewright/engine-wasm";
import { useGettingStarted } from "./getting-started";

/**
 * Render queue (8.11): exports wait their turn and run one after another,
 * so one press can make the YouTube master, a vertical cut and a GIF. The
 * queue outlives page switches; each job renders the timeline as it is when
 * its turn comes.
 */

export interface JobSettings {
  quality: ExportQuality;
  /** Fit the file into this many bytes instead of `quality`. */
  targetBytes?: number;
  format: ExportFormat;
  size: { width: number; height: number };
  fileName: string;
  range?: { from: number; to: number };
  loudness?: number;
  /** Render the timeline reshaped to `size` (a 9:16, 1:1 or 16:9 version), filling the frame centred or following the action. */
  version?: { shape: Shape; follow: boolean };
  /** Which timeline: an extra timeline's id; absent or null is the main one. */
  timeline?: string | null;
  /** Draw the timeline's timecode (after `label`, when not empty) at the bottom of every frame, for review copies. */
  burnIn?: { label: string };
}

/**
 * The timeline as a version of another shape, for a job: works out each
 * picture's shape and, with `follow`, where the action is in each clip.
 */
export async function versionView(full: ProjectView, size: { width: number; height: number }, follow: boolean, onProgress: (f: number, note: string) => void, signal?: AbortSignal): Promise<ProjectView> {
  const { fillable, reshapeView } = await import("../export/versions");
  // Compound clips are reshaped clip by clip, as the clips inside them.
  const view = (await import("../player/compound")).flattenView(full);
  const { mediaAspect, reframeKeys } = await import("./reframe");
  const clips = view.tracks.filter((t) => t.kind === "video").flatMap((t) => t.clips.filter((c) => fillable(view, c)));
  const aspects = new Map<string, number>();
  for (const id of new Set(clips.map((c) => c.media))) {
    const m = view.media.find((x) => x.id === id)!;
    try {
      aspects.set(id, await mediaAspect(m));
    } catch {
      // Offline media is left as it is; the export says so later.
    }
  }
  const keys = new Map<string, TransformKey[]>();
  if (follow) {
    const moving = clips.filter((c) => !c.freeze && !view.media.find((m) => m.id === c.media)?.still && aspects.has(c.media));
    for (let i = 0; i < moving.length; i++) {
      if (signal?.aborted) break;
      const c = moving[i]!;
      const m = view.media.find((x) => x.id === c.media)!;
      try {
        const k = await reframeKeys(c, m, size.width / size.height, (f) => onProgress((i + f) / moving.length, `Following the action, clip ${i + 1} of ${moving.length}`), aspects.get(c.media));
        if (k?.length) keys.set(c.id, k);
      } catch {
        // That clip is centred instead.
      }
    }
  }
  return reshapeView(view, size, aspects, keys);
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
  const fit = s.targetBytes ? `, under ${Math.round(s.targetBytes / 1_000_000)} MB` : "";
  const burn = s.burnIn && fmt.video ? ", timecode burned in" : "";
  return `${fmt.label}${size}${range}${fit}${burn}`;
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
        const { exportTimeline } = await import("../export/render");
        const { quality, targetBytes, format, size, range, loudness, fileName, version, timeline } = job.settings;
        const shaped = version
          ? await versionView(exportView(session, timeline ?? null), size, version.follow, (f, note) => patch(job.id, { state: "running", progress: f * 0.1, note, started }), abort.signal)
          : exportView(session, timeline ?? null);
        const view = job.settings.burnIn ? (await import("../export/burn-in")).burnInView(shaped, job.settings.burnIn.label) : shaped;
        if (abort.signal.aborted) throw Object.assign(new Error("cancelled"), { name: "ExportCancelledError" });
        const common = {
          quality,
          ...(targetBytes ? { targetBytes } : {}),
          format,
          size,
          fileName,
          ...(range ? { range } : {}),
          ...(loudness !== undefined ? { loudness } : {}),
          signal: abort.signal,
          onProgress: (progress: number, note: string) => patch(job.id, { state: "running", progress, note, started }),
        };
        const onPage = async () => {
          const writable = job.handle ? await job.handle.createWritable() : undefined;
          return exportTimeline(view, exportSource, { ...common, ...(writable ? { writable: writable as unknown as WritableStream } : {}) });
        };
        const { canExportInBackground, exportInBackground, BackgroundUnavailable } = await import("../export/background");
        let result: ExportResult;
        if (canExportInBackground(format)) {
          try {
            // Render in a worker so the editor stays smooth; the page takes over if the worker cannot start.
            result = await exportInBackground(view, exportSource, { ...common, ...(job.handle ? { handle: job.handle } : {}) });
          } catch (e) {
            if (!(e instanceof BackgroundUnavailable)) throw e;
            result = await onPage();
          }
        } else result = await onPage();
        const url = result.blob ? URL.createObjectURL(result.blob) : null;
        patch(job.id, { state: "done", result, ms: performance.now() - started, url });
        useGettingStarted.getState().markExported();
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
