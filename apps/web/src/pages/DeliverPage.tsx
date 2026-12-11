import { useRef, useState } from "react";
import { create } from "zustand";
import { Panel } from "./Panel";
import { ChaptersPanel } from "./edit/Markers";
import { useProject, useProjectView } from "../state/project";
import { exportSource } from "../state/media-files";
import { timecode, timelineEnd } from "../player/resolve";
import { usePlayback } from "../player/playback-store";
import { flicksToSeconds } from "@framewright/engine-wasm";
import type { ExportQuality, ExportResult } from "../export/render";

type Job =
  | { state: "idle" }
  | { state: "running"; progress: number; note: string; started: number }
  | { state: "done"; result: ExportResult; ms: number; name: string; url: string | null }
  | { state: "failed"; reason: string };

/** The export job outlives page switches, so you can keep editing meanwhile. */
const useJob = create<{ job: Job; abort: AbortController | null }>(() => ({ job: { state: "idle" }, abort: null }));

const QUALITIES: { id: ExportQuality; label: string }[] = [
  { id: "medium", label: "Good (small file)" },
  { id: "high", label: "High (recommended)" },
  { id: "very-high", label: "Very high (large file)" },
];

type SavePicker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;

/** Save the frame at the playhead, full size, as a PNG. */
async function saveStill(fileName: string): Promise<void> {
  const session = useProject.getState().session;
  if (!session) return;
  const view = session.view();
  const t = usePlayback.getState().t;
  const name = `${fileName} ${timecode(t, view.fpsNum, view.fpsDen).replace(/:/g, "-")}.png`;
  try {
    const { exportStill } = await import("../export/render");
    const blob = await exportStill(view, exportSource, t);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    useProject.setState({ notice: `Saved ${name}` });
  } catch (e) {
    useProject.setState({ notice: `Could not save the frame: ${e instanceof Error ? e.message : String(e)}` });
  }
}

const LOUDNESS = [
  { id: "mixed", label: "As mixed", lufs: undefined },
  { id: "-14", label: "YouTube and streaming (-14 LUFS)", lufs: -14 },
  { id: "-16", label: "Podcast (-16 LUFS)", lufs: -16 },
  { id: "-23", label: "Broadcast EBU R128 (-23 LUFS)", lufs: -23 },
] as const;

async function runExport(
  quality: ExportQuality,
  fileName: string,
  range?: { from: number; to: number },
  loudness?: number,
): Promise<void> {
  const session = useProject.getState().session;
  if (!session) return;
  const view = session.view();
  const name = fileName.endsWith(".mp4") ? fileName : `${fileName}.mp4`;
  // Stream to a file the user picks where the browser allows it (Chrome,
  // the desktop app); otherwise build in memory and offer a download.
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  let writable: FileSystemWritableFileStream | undefined;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: name, types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }] });
      writable = await handle.createWritable();
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // the user closed the dialog
      writable = undefined;
    }
  }
  const abort = new AbortController();
  const started = performance.now();
  useJob.setState({ abort, job: { state: "running", progress: 0, note: "Starting", started } });
  try {
    const { exportTimeline } = await import("../export/render");
    const result = await exportTimeline(view, exportSource, {
      quality,
      ...(range ? { range } : {}),
      ...(loudness !== undefined ? { loudness } : {}),
      ...(writable ? { writable: writable as unknown as WritableStream } : {}),
      signal: abort.signal,
      onProgress: (progress, note) => useJob.setState({ job: { state: "running", progress, note, started } }),
    });
    const url = result.blob ? URL.createObjectURL(result.blob) : null;
    useJob.setState({ abort: null, job: { state: "done", result, ms: performance.now() - started, name, url } });
  } catch (e) {
    const err = e as Error;
    useJob.setState({
      abort: null,
      job: err.name === "ExportCancelledError" ? { state: "idle" } : { state: "failed", reason: err.message || String(e) },
    });
  }
}

function lufs(v: number): string {
  return Number.isFinite(v) ? `${v.toFixed(1)} LUFS` : "silence";
}

function speed(seconds: number, ms: number): string {
  const x = seconds / (ms / 1000);
  return x >= 1 ? x.toFixed(1) : x.toFixed(2);
}

export default function DeliverPage() {
  const view = useProjectView();
  const { job, abort } = useJob();
  const [quality, setQuality] = useState<ExportQuality>("high");
  const [fileName, setFileName] = useState("");
  const [level, setLevel] = useState<(typeof LOUDNESS)[number]["id"]>("mixed");
  const link = useRef<HTMLAnchorElement>(null);
  const end = view ? timelineEnd(view) : 0;
  const defaultName = (view?.name ?? "Untitled project").replace(/[\\/:*?"<>|]+/g, "-");
  const busy = job.state === "running";
  // Range: the whole timeline, or between two markers (Start and End count as markers).
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState<number | null>(null);
  const marks = (view?.markers ?? []).map((m) => ({ secs: flicksToSeconds(m.at), name: m.name })).filter((m) => m.secs < end);
  const rangeTo = to === null ? end : Math.min(to, end);
  const ranged = from > 0 || rangeTo < end;
  const tc = (s: number) => (view ? timecode(s, view.fpsNum, view.fpsDen) : "");

  return (
    <>
      <Panel title="Render settings">
        <form
          className="deliver"
          onSubmit={(e) => {
            e.preventDefault();
            void runExport(quality, fileName.trim() || defaultName, ranged ? { from, to: rangeTo } : undefined, LOUDNESS.find((l) => l.id === level)?.lufs);
          }}
        >
          <label className="deliver__row">
            <span>File name</span>
            <input value={fileName} placeholder={defaultName} onChange={(e) => setFileName(e.target.value)} disabled={busy} />
          </label>
          <label className="deliver__row">
            <span>Quality</span>
            <select value={quality} onChange={(e) => setQuality(e.target.value as ExportQuality)} disabled={busy}>
              {QUALITIES.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </label>
          <label className="deliver__row">
            <span>Loudness</span>
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} disabled={busy}>
              {LOUDNESS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <div className="deliver__row deliver__range">
            <span>Range</span>
            <select aria-label="From" value={from} onChange={(e) => setFrom(Number(e.target.value))} disabled={busy}>
              <option value={0}>Start</option>
              {marks.map((m) => (
                <option key={`f${m.secs}`} value={m.secs}>
                  {m.name || "Marker"} ({tc(m.secs)})
                </option>
              ))}
            </select>
            <span aria-hidden="true">to</span>
            <select aria-label="To" value={to ?? "end"} onChange={(e) => setTo(e.target.value === "end" ? null : Number(e.target.value))} disabled={busy}>
              {marks.map((m) => (
                <option key={`t${m.secs}`} value={m.secs}>
                  {m.name || "Marker"} ({tc(m.secs)})
                </option>
              ))}
              <option value="end">End</option>
            </select>
          </div>
          {ranged && rangeTo <= from ? <p className="deliver__warn">The range ends before it starts.</p> : null}
          <p className="deliver__summary">
            {view
              ? `MP4 (H.264 + AAC), ${view.width}×${view.height} at ${+(view.fpsNum / view.fpsDen).toFixed(3)} fps, ${timecode(rangeTo - from, view.fpsNum, view.fpsDen)} long${ranged ? ` (${tc(from)} to ${tc(rangeTo)})` : ""}. Uses the hardware encoder when there is one; your media never leaves this device.`
              : "Loading the engine…"}
          </p>
          <div className="grade__actions">
            <button type="submit" className="btn btn-accent" disabled={busy || !view || end <= 0 || rangeTo <= from}>
              {end <= 0 ? "Add clips to export" : "Export"}
            </button>
            <button type="button" className="btn" disabled={!view || end <= 0} onClick={() => void saveStill(fileName.trim() || defaultName)} title="The frame at the playhead, full size">
              Save frame as PNG
            </button>
          </div>
        </form>
        <h3 className="deliver__sub">YouTube chapters</h3>
        <ChaptersPanel />
      </Panel>
      <Panel title="Render queue">
        <div className="deliver__job" aria-live="polite">
          {job.state === "idle" ? <p>No jobs yet.</p> : null}
          {job.state === "running" ? (
            <>
              <p>
                {job.note}: {Math.round(job.progress * 100)}%
              </p>
              <progress max={1} value={job.progress} aria-label="Export progress" />
              <button type="button" className="btn" onClick={() => abort?.abort()}>
                Cancel
              </button>
            </>
          ) : null}
          {job.state === "done" ? (
            <>
              <p className="deliver__ok">
                Exported {job.name}: {job.result.frames} frames in {(job.ms / 1000).toFixed(1)} s (
                {speed(job.result.seconds, job.ms)}× real time).
              </p>
              {job.result.loudness ? (
                <p>
                  Sound measured {lufs(job.result.loudness.measured)}, delivered at {lufs(job.result.loudness.result)}
                  {job.result.loudness.limitedByPeak ? " (held back so peaks stay under -1 dB)" : ""}.
                </p>
              ) : null}
              {job.result.silent ? (
                <p className="deliver__warn">This device has no audio encoder, so the file has no sound.</p>
              ) : null}
              {job.result.usedProxies > 0 ? (
                <p className="deliver__warn">
                  {job.result.usedProxies} file(s) were not open this session, so their proxy was used. Import the originals
                  again for full quality.
                </p>
              ) : null}
              {job.url ? (
                <a ref={link} className="btn btn-accent" href={job.url} download={job.name}>
                  Download {job.name}
                </a>
              ) : (
                <p>Saved where you chose.</p>
              )}
            </>
          ) : null}
          {job.state === "failed" ? <p className="deliver__warn">Export failed: {job.reason}</p> : null}
        </div>
      </Panel>
    </>
  );
}
