import { useEffect, useRef, useState } from "react";
import { PRESETS, shapeWarning } from "../export/presets";
import { create } from "zustand";
import { Panel } from "./Panel";
import { ChaptersPanel } from "./edit/Markers";
import { useProject, useProjectView } from "../state/project";
import { exportSource } from "../state/media-files";
import { timecode, timelineEnd } from "../player/resolve";
import { usePlayback } from "../player/playback-store";
import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { defaultTitleTrack, subtitleFile, titleTracks, type SubtitleFormat } from "../export/subtitles";
import type { ExportQuality, ExportResult } from "../export/render";
import { FORMATS, SIZES, formatInfo, outputSize, withExtension, type ExportFormat, type SizeId } from "../export/formats";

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

/** Save the titles of one track as a .srt or .vtt file, lined up with the export range. */
function SubtitlesPanel({ name, from, to }: { name: string; from: number; to: number }) {
  const view = useProjectView();
  const [track, setTrack] = useState<string | null>(null);
  if (!view) return null;
  const tracks = titleTracks(view);
  const chosen = tracks.some((t) => t.id === track) ? track! : defaultTitleTrack(view);
  if (!chosen) return <p className="inspector__hint">Titles on a track can be saved as a subtitle file. Import a .srt or add titles first.</p>;
  const save = (format: SubtitleFormat) => {
    const text = subtitleFile(view, chosen, format, secondsToFlicks(from), secondsToFlicks(to));
    const file = `${name}.${format}`;
    const url = URL.createObjectURL(new Blob([text], { type: format === "srt" ? "application/x-subrip" : "text/vtt" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    useProject.setState({ notice: `Saved ${file}` });
  };
  return (
    <div className="chapters">
      <p className="inspector__hint">Titles also show in the exported video. Save them as a file for YouTube captions or players that switch subtitles on and off.</p>
      <label className="deliver__row">
        <span>Track</span>
        <select value={chosen} onChange={(e) => setTrack(e.target.value)} aria-label="Subtitle track">
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.count} title{t.count === 1 ? "" : "s"})
            </option>
          ))}
        </select>
      </label>
      <div className="grade__actions">
        <button type="button" className="btn" onClick={() => save("srt")}>
          Save .srt
        </button>
        <button type="button" className="btn" onClick={() => save("vtt")}>
          Save .vtt
        </button>
      </div>
    </div>
  );
}

const LOUDNESS = [
  { id: "mixed", label: "As mixed", lufs: undefined },
  { id: "-14", label: "YouTube and streaming (-14 LUFS)", lufs: -14 },
  { id: "-16", label: "Podcast (-16 LUFS)", lufs: -16 },
  { id: "-23", label: "Broadcast EBU R128 (-23 LUFS)", lufs: -23 },
] as const;

interface Job0 {
  quality: ExportQuality;
  format: ExportFormat;
  size: { width: number; height: number };
  fileName: string;
  range?: { from: number; to: number };
  loudness?: number;
}

async function runExport({ quality, format, size, fileName, range, loudness }: Job0): Promise<void> {
  const session = useProject.getState().session;
  if (!session) return;
  const view = session.view();
  const fmt = formatInfo(format);
  const name = withExtension(fileName, format);
  // Stream to a file the user picks where the browser allows it (Chrome,
  // the desktop app); otherwise build in memory and offer a download.
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  let writable: FileSystemWritableFileStream | undefined;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: name, types: [{ description: fmt.label, accept: { [fmt.mime]: [`.${fmt.ext}`] } }] });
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
      format,
      size,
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
  const [format, setFormat] = useState<ExportFormat>("mp4-h264");
  const [sizeId, setSizeId] = useState<SizeId>("project");
  const size = view ? outputSize(view, sizeId) : { width: 1920, height: 1080 };
  const fmt = formatInfo(format);
  // Which video codecs this device can encode at the chosen size.
  const [usable, setUsable] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let live = true;
    void import("mediabunny").then(async ({ canEncodeVideo }) => {
      const out: Record<string, boolean> = {};
      for (const f of FORMATS) out[f.id] = f.video === null || f.video === "avc" || f.video === "gif" || (await canEncodeVideo(f.video, size).catch(() => false));
      if (live) setUsable(out);
    });
    return () => {
      live = false;
    };
  }, [size.width, size.height]);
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
  const [presetId, setPresetId] = useState("custom");
  const preset = PRESETS.find((p) => p.id === presetId) ?? null;
  const warning = preset && view ? shapeWarning(preset, view) : null;
  function choosePreset(id: string) {
    setPresetId(id);
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setFormat(p.format);
    setSizeId(p.size);
    setQuality(p.quality);
    setLevel(p.loudness);
  }
  // Changing a setting by hand leaves the preset.
  const custom = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPresetId("custom");
  };

  return (
    <>
      <Panel title="Render settings">
        <form
          className="deliver"
          onSubmit={(e) => {
            e.preventDefault();
            const lufs = LOUDNESS.find((l) => l.id === level)?.lufs;
            void runExport({
              quality,
              format,
              size,
              fileName: fileName.trim() || defaultName,
              ...(ranged ? { range: { from, to: rangeTo } } : {}),
              ...(lufs !== undefined ? { loudness: lufs } : {}),
            });
          }}
        >
          <label className="deliver__row">
            <span>Preset</span>
            <select aria-label="Preset" value={presetId} onChange={(e) => choosePreset(e.target.value)} disabled={busy}>
              <option value="custom">Custom</option>
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id} disabled={usable[p.format] === false}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {preset ? <p className="inspector__hint deliver__note">{preset.note}</p> : null}
          {warning ? (
            <p className="inspector__hint deliver__shape" role="status">
              {warning}
            </p>
          ) : null}
          <label className="deliver__row">
            <span>File name</span>
            <input value={fileName} placeholder={defaultName} onChange={(e) => setFileName(e.target.value)} disabled={busy} />
          </label>
          <label className="deliver__row">
            <span>Format</span>
            <select value={format} onChange={(e) => custom(setFormat)(e.target.value as ExportFormat)} disabled={busy}>
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id} disabled={usable[f.id] === false}>
                  {f.label}
                  {usable[f.id] === false ? " (no encoder on this device)" : ""}
                </option>
              ))}
            </select>
          </label>
          {fmt.video ? (
            <label className="deliver__row">
              <span>Size</span>
              <select value={sizeId} onChange={(e) => custom(setSizeId)(e.target.value as SizeId)} disabled={busy}>
                {SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                    {view ? ` · ${outputSize(view, s.id).width}×${outputSize(view, s.id).height}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fmt.video && fmt.video !== "gif" ? (
            <label className="deliver__row">
              <span>Quality</span>
              <select value={quality} onChange={(e) => custom(setQuality)(e.target.value as ExportQuality)} disabled={busy}>
                {QUALITIES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fmt.container !== "gif" ? (
            <label className="deliver__row">
              <span>Loudness</span>
              <select value={level} onChange={(e) => custom(setLevel)(e.target.value as typeof level)} disabled={busy}>
                {LOUDNESS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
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
              ? `${fmt.label}${fmt.video ? `, ${size.width}×${size.height} at ${+(view.fpsNum / view.fpsDen).toFixed(3)} fps` : ""}, ${timecode(rangeTo - from, view.fpsNum, view.fpsDen)} long${ranged ? ` (${tc(from)} to ${tc(rangeTo)})` : ""}. ${fmt.note} Uses the hardware encoder when there is one; your media never leaves this device.`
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
        <h3 className="deliver__sub">Subtitles</h3>
        <SubtitlesPanel name={fileName.trim() || defaultName} from={from} to={rangeTo} />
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
                Exported {job.name}: {job.result.codec === "none" ? `${job.result.seconds.toFixed(1)} s of sound` : `${job.result.frames} frames at ${job.result.width}×${job.result.height}`} in {(job.ms / 1000).toFixed(1)} s (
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
