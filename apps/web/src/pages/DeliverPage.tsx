import "../styles/deliver-layout.css";
import { Archive, Briefcase, ClipboardCopy, Film, ImageDown, ListPlus, Mic, MonitorPlay, Monitor, Settings2, Smartphone, Square, AtSign, Upload, type LucideIcon } from "lucide-react";
import "../styles/deliver-polish.css";

const PRESET_ICONS: Record<string, LucideIcon> = {
  "youtube-1080": MonitorPlay,
  "youtube-4k": Monitor,
  shorts: Smartphone,
  "instagram-feed": Square,
  x: AtSign,
  linkedin: Briefcase,
  podcast: Mic,
  master: Archive,
};
import { markedRange, useTimelineRange } from "../state/timeline-range";
import { useSelection } from "../state/selection";
import { rangePoints, selectionSpan } from "../export/range-points";
import { rangeMarkerJobs, type RangeJob } from "../export/range-jobs";
import "../styles/deliver-range.css";
import { useEffect, useRef, useState } from "react";
import { PRESETS, defaultPresetFor, lengthWarning, shapeOf as presetShapeOf, shapeWarning } from "../export/presets";
import { Panel } from "./Panel";
import "../styles/queue.css";
import { ChaptersPanel } from "./edit/Markers";
import { ThumbnailPanel } from "./ThumbnailPanel";
import { useProject } from "../state/project";
import { canCopyPicture, copyFrame, saveFrame } from "../state/frame-still";
import { timelinesOf, useDeliverTimeline, useExportView } from "../state/timelines";
import { timecode, timelineEnd } from "../player/resolve";
import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { defaultTitleTrack, subtitleFile, titleTracks, type SubtitleFormat } from "../export/subtitles";
import type { ExportQuality } from "../export/render";
import { otherShapes, versionName, versionSize } from "../export/versions";
import type { Shape } from "../export/presets";
import "../styles/versions.css";
import { cancelRunning, clearFinished, jobLabel, queueExport, removeJob, runQueue, useRenderQueue, type JobSettings, type QueueJob } from "../state/render-queue";
import { edlTracks, toEdl, toOtio } from "../export/interchange";
import { toFcpXml } from "../export/fcpxml";
import { FORMATS, SIZES, formatInfo, outputSize, type ExportFormat, type SizeId } from "../export/formats";
import { MB, SIZE_TARGETS, audioBitrate, fitBitrate, longestFit } from "../export/fit-size";
import { Preflight } from "./deliver/Preflight";
import { canNotify, setExportNotify, useExportAlerts } from "../state/export-alerts";
import "../styles/export-alerts.css";

const QUALITIES: { id: ExportQuality; label: string }[] = [
  { id: "medium", label: "Good (small file)" },
  { id: "high", label: "High (recommended)" },
  { id: "very-high", label: "Very high (large file)" },
];


/** Save the frame at the playhead, full size, as a PNG. */
/** Save the titles of one track as a .srt or .vtt file, lined up with the export range. */
function SubtitlesPanel({ name, from, to }: { name: string; from: number; to: number }) {
  const view = useExportView();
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

/** Save a text file the browser downloads. */
function download(text: string, file: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  useProject.setState({ notice: `Saved ${file}` });
}

/** The cut as an OpenTimelineIO file or an EDL, to finish in another editor. */
function InterchangePanel({ name }: { name: string }) {
  const view = useExportView();
  const [track, setTrack] = useState<string | null>(null);
  if (!view) return null;
  const tracks = edlTracks(view);
  const chosen = tracks.some((t) => t.id === track) ? track! : (tracks[0]?.id ?? "");
  const empty = !view.tracks.some((t) => t.clips.length > 0);
  return (
    <div className="chapters">
      <p className="inspector__hint">
        Send the cut to DaVinci Resolve, Premiere Pro or another editor. The file lists the cuts and names each media file, so keep the media next to it; titles, colour and effects stay here.
      </p>
      {tracks.length > 1 ? (
        <label className="deliver__row">
          <span>EDL track</span>
          <select value={chosen} onChange={(e) => setTrack(e.target.value)} aria-label="EDL track">
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="grade__actions">
        <button type="button" className="btn" disabled={empty} onClick={() => download(toOtio(view), `${name}.otio`, "application/json")} title="Every track, with gaps, dissolves, speed changes and markers">
          Save .otio
        </button>
        <button type="button" className="btn" disabled={empty} onClick={() => download(toFcpXml(view), `${name}.xml`, "application/xml")} title="Final Cut Pro 7 XML: Premiere Pro, DaVinci Resolve and Avid import it">
          Save .xml
        </button>
        <button type="button" className="btn" disabled={!chosen} onClick={() => download(toEdl(view, chosen), `${name}.edl`, "text/plain")} title="One video track as a CMX 3600 edit list">
          Save .edl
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

function lufs(v: number): string {
  return Number.isFinite(v) ? `${v.toFixed(1)} LUFS` : "silence";
}

function speed(seconds: number, ms: number): string {
  const x = seconds / (ms / 1000);
  return x >= 1 ? x.toFixed(1) : x.toFixed(2);
}

export default function DeliverPage() {
  const view = useExportView();
  const { jobs } = useRenderQueue();
  const [quality, setQuality] = useState<ExportQuality>("high");
  // Fit the file into a size (MB); null exports at the chosen quality.
  const [fitMb, setFitMb] = useState<number | null>(null);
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
      for (const f of FORMATS) out[f.id] = f.video === null || f.video === "avc" || f.video === "gif" || f.video === "webp" || f.video === "png" || (await canEncodeVideo(f.video, size).catch(() => false));
      if (live) setUsable(out);
    });
    return () => {
      live = false;
    };
  }, [size.width, size.height]);
  const [level, setLevel] = useState<(typeof LOUDNESS)[number]["id"]>("mixed");
  const end = view ? timelineEnd(view) : 0;
  const defaultName = (view?.name ?? "Untitled project").replace(/[\\/:*?"<>|]+/g, "-");
  // Range: the whole timeline, or between two markers (Start and End count as markers).
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState<number | null>(null);
  // A range marker offers its end as a point too.
  const marks = (view?.markers ?? [])
    .flatMap((m) => [{ secs: flicksToSeconds(m.at), name: m.name }, ...(m.length ? [{ secs: flicksToSeconds(m.at + m.length), name: `${m.name || "Marker"} end` }] : [])])
    .filter((m) => m.secs < end);
  const rangeJobs = view ? rangeMarkerJobs(view.markers ?? [], end) : [];
  const inOut = useTimelineRange();
  const selectedIds = useSelection((st) => st.clips);
  const selSpan = view ? selectionSpan(view, selectedIds) : null;
  const points = rangePoints(end, marks, inOut, selSpan);
  const marked = markedRange(inOut);
  const useRange = (r: readonly [number, number]) => {
    setFrom(r[0] > 0 ? r[0] : 0);
    setTo(r[1] < end ? r[1] : null);
  };
  const rangeTo = to === null ? end : Math.min(to, end);
  const ranged = from > 0 || rangeTo < end;
  const tc = (s: number) => (view ? timecode(s, view.fpsNum, view.fpsDen) : "");
  const [presetId, setPresetId] = useState("custom");
  const preset = PRESETS.find((p) => p.id === presetId) ?? null;
  const warning = preset && view ? (shapeWarning(preset, view) ?? lengthWarning(preset, rangeTo - from)) : null;
  function choosePreset(id: string) {
    setPresetId(id);
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setFormat(p.format);
    setSizeId(p.size);
    setQuality(p.quality);
    setFitMb(null);
    setLevel(p.loudness);
  }
  // Start on the platform preset that fits the project's frame; Custom is one click away.
  const presetApplied = useRef(false);
  useEffect(() => {
    if (presetApplied.current || !view) return;
    presetApplied.current = true;
    choosePreset(defaultPresetFor(view));
  });
  // A project changed to another shape (or a copy in another shape opened):
  // move off a platform preset that no longer fits.
  const shapeNow = view ? presetShapeOf(view) : null;
  useEffect(() => {
    if (view && preset && shapeWarning(preset, view)) choosePreset(defaultPresetFor(view));
  }, [shapeNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const [versions, setVersions] = useState<Shape[]>([]);
  const [follow, setFollow] = useState(true);
  const [burnIn, setBurnIn] = useState(false);
  const shapes = view ? otherShapes(view) : [];
  const chosenVersions = fmt.video ? shapes.filter((v) => versions.includes(v.shape)) : [];
  const bitrateVideo = fmt.video === "avc" || fmt.video === "hevc" || fmt.video === "av1" || fmt.video === "vp9";
  const sizeFits = bitrateVideo && fitMb !== null;
  const fitTooSmall = sizeFits && rangeTo > from && fitBitrate(fitMb * MB, rangeTo - from, audioBitrate("aac")) === null;
  async function addJob(start: boolean, only?: RangeJob) {
    const lufs = LOUDNESS.find((l) => l.id === level)?.lufs;
    const base = fileName.trim() || defaultName;
    const settings: JobSettings = {
      quality,
      ...(fitMb && sizeFits ? { targetBytes: fitMb * MB } : {}),
      format,
      size,
      fileName: only ? `${base.replace(/\.[a-z0-9]{2,4}$/i, "")} - ${only.name}` : base,
      timeline: useDeliverTimeline.getState().seq,
      ...(only ? { range: { from: only.from, to: only.to } } : ranged ? { range: { from, to: rangeTo } } : {}),
      ...(lufs !== undefined ? { loudness: lufs } : {}),
      ...(burnIn && fmt.video ? { burnIn: { label: (only ? `${base} - ${only.name}` : base).replace(/\.[a-z0-9]{2,4}$/i, "") } } : {}),
    };
    const label = jobLabel(settings, tc) + (preset ? ` (${preset.label})` : "");
    const id = await queueExport(settings, label, start);
    if (id === null) return id;
    for (const v of chosenVersions) {
      const vs: JobSettings = { ...settings, size: versionSize(size, v.shape), fileName: versionName(settings.fileName, v.suffix), version: { shape: v.shape, follow } };
      await queueExport(vs, `${jobLabel(vs, tc)} (${v.label}${follow ? ", following the action" : ", centred"})`, start);
    }
    return id;
  }
  /** One job per range marker with these settings, rendered one after another. */
  async function queueRanges() {
    let added = 0;
    for (const r of rangeJobs) {
      if (fitMb && sizeFits && fitBitrate(fitMb * MB, r.to - r.from, audioBitrate("aac")) === null) continue;
      if ((await addJob(false, r)) === null) break;
      added++;
    }
    if (added > 0) void runQueue();
    const skipped = rangeJobs.length - added;
    useProject.setState({ notice: `Queued ${added} range export${added === 1 ? "" : "s"}${skipped ? `; ${skipped} left out (too long for the size limit or cancelled)` : ""}` });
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
            void addJob(true);
          }}
        >
          <TimelineChoice />
          <div className="deliver__presets" role="radiogroup" aria-label="Preset">
            {PRESETS.map((p) => {
              const Icon = PRESET_ICONS[p.id] ?? Film;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={presetId === p.id}
                  className="deliver__preset"
                  disabled={usable[p.format] === false}
                  title={p.note}
                  onClick={() => choosePreset(p.id)}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span>{p.label}</span>
                </button>
              );
            })}
            <button type="button" role="radio" aria-checked={presetId === "custom"} className="deliver__preset" title="Your own settings below" onClick={() => choosePreset("custom")}>
              <Settings2 size={20} aria-hidden="true" />
              <span>Custom</span>
            </button>
          </div>
          {preset ? <p className="inspector__hint deliver__note">{preset.note}</p> : null}
          {warning ? (
            <p className="inspector__hint deliver__shape" role="status">
              {warning}
            </p>
          ) : null}
          <label className="deliver__row">
            <span>File name</span>
            <input value={fileName} placeholder={defaultName} onChange={(e) => setFileName(e.target.value)} />
          </label>
          <label className="deliver__row">
            <span>Format</span>
            <select value={format} onChange={(e) => custom(setFormat)(e.target.value as ExportFormat)}>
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
              <select value={sizeId} onChange={(e) => custom(setSizeId)(e.target.value as SizeId)}>
                {SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                    {view ? ` · ${outputSize(view, s.id).width}×${outputSize(view, s.id).height}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {bitrateVideo ? (
            <label className="deliver__row" title="Squeeze the file under a size limit, such as Discord's 10 MB or an email's 25 MB. The picture gets softer the longer the video.">
              <span>File size</span>
              <select aria-label="File size" value={fitMb ?? ""} onChange={(e) => custom(setFitMb)(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Any size (by quality)</option>
                {SIZE_TARGETS.map((t) => (
                  <option key={t.mb} value={t.mb}>
                    Under {t.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fitTooSmall ? (
            <p className="deliver__warn">
              {rangeTo - from > 0 ? `${Math.round(rangeTo - from)} s` : "This"} is too long for {fitMb} MB: about {Math.floor(longestFit(fitMb! * MB, audioBitrate("aac")))} s fits. Export a shorter range or pick a bigger size.
            </p>
          ) : null}
          {bitrateVideo && !sizeFits ? (
            <label className="deliver__row">
              <span>Quality</span>
              <select value={quality} onChange={(e) => custom(setQuality)(e.target.value as ExportQuality)}>
                {QUALITIES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fmt.audio.length > 0 ? (
            <label className="deliver__row">
              <span>Loudness</span>
              <select value={level} onChange={(e) => custom(setLevel)(e.target.value as typeof level)}>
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
            <select aria-label="From" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
              <option value={0}>Start</option>
              {points.map((m) => (
                <option key={`f${m.secs}`} value={m.secs}>
                  {m.label} ({tc(m.secs)})
                </option>
              ))}
            </select>
            <span aria-hidden="true">to</span>
            <select aria-label="To" value={to ?? "end"} onChange={(e) => setTo(e.target.value === "end" ? null : Number(e.target.value))}>
              {points.map((m) => (
                <option key={`t${m.secs}`} value={m.secs}>
                  {m.label} ({tc(m.secs)})
                </option>
              ))}
              <option value="end">End</option>
            </select>
            <span className="deliver__range-quick seg">
              <button type="button" className="seg__btn" disabled={!marked} onClick={() => marked && useRange(marked)} title={marked ? "Export between the timeline In and Out" : "Mark an In (I) and an Out (O) on the timeline first"}>
                In to Out
              </button>
              <button type="button" className="seg__btn" disabled={!selSpan} onClick={() => selSpan && useRange(selSpan)} title={selSpan ? "Export just the selected clips' stretch of the timeline" : "Select clips on the timeline first"}>
                Selected clips
              </button>
              <button type="button" className="seg__btn" disabled={!ranged} onClick={() => useRange([0, end])}>
                Whole timeline
              </button>
            </span>
          </div>
          {fmt.video && shapes.length > 0 ? (
            <div className="deliver__row deliver__versions" role="group" aria-label="Also make">
              <span>Also make</span>
              <span className="deliver__checks">
                {shapes.map((v) => (
                  <label key={v.shape}>
                    <input
                      type="checkbox"
                      checked={versions.includes(v.shape)}
                      onChange={(e) => setVersions((list) => (e.target.checked ? [...list, v.shape] : list.filter((x) => x !== v.shape)))}
                    />{" "}
                    {v.label}
                    {` · ${versionSize(size, v.shape).width}×${versionSize(size, v.shape).height}`}
                  </label>
                ))}
                {chosenVersions.length > 0 ? (
                  <label title="Each shot slides to keep the action in the frame (smart reframe); off centres them">
                    <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow the action
                  </label>
                ) : null}
              </span>
            </div>
          ) : null}
          {fmt.video ? (
            <label className="deliver__row deliver__burn" title="For review copies: the timeline's timecode and the file's name at the bottom of every frame, so notes can point at an exact frame. The project is not changed.">
              <span>Review copy</span>
              <span>
                <input type="checkbox" checked={burnIn} onChange={(e) => setBurnIn(e.target.checked)} /> Burn in timecode
              </span>
            </label>
          ) : null}
          {ranged && rangeTo <= from ? <p className="deliver__warn">The range ends before it starts.</p> : null}
          {view && rangeTo > from ? <Preflight view={view} from={from} to={rangeTo} /> : null}
          <p className="deliver__summary">
            {view
              ? `${fmt.label}${fmt.video ? `, ${size.width}×${size.height} at ${+(view.fpsNum / view.fpsDen).toFixed(3)} fps` : ""}, ${timecode(rangeTo - from, view.fpsNum, view.fpsDen)} long${ranged ? ` (${tc(from)} to ${tc(rangeTo)})` : ""}. ${sizeFits && !fitTooSmall ? `Fits under ${fitMb} MB. ` : ""}${fmt.note} Uses the hardware encoder when there is one; your media never leaves this device.`
              : "Loading the engine…"}
          </p>
          <div className="grade__actions deliver__actions">
            <button type="submit" className="btn btn-accent deliver__go" disabled={!view || end <= 0 || rangeTo <= from || fitTooSmall}>
              <Upload size={17} aria-hidden="true" />
              {end <= 0 ? "Add clips to export" : "Export"}
            </button>
            <button type="button" className="btn" disabled={!view || end <= 0 || rangeTo <= from || fitTooSmall} onClick={() => void addJob(false)} title="Keep these settings as a job; render the queue when it is ready">
              <ListPlus size={16} aria-hidden="true" />
              Add to queue
            </button>
            {rangeJobs.length > 0 ? (
              <button type="button" className="btn" disabled={!view} onClick={() => void queueRanges()} title={`Export each range marker as its own file with these settings: ${rangeJobs.map((r) => r.name).join(", ")}`}>
                Export each range ({rangeJobs.length})
              </button>
            ) : null}
            <button type="button" className="btn" disabled={!view || end <= 0} onClick={() => void saveFrame(fileName.trim() || defaultName)} title="The frame at the playhead, full size">
              <ImageDown size={16} aria-hidden="true" />
              Save frame
            </button>
            {canCopyPicture() ? (
              <button type="button" className="btn" disabled={!view || end <= 0} onClick={() => void copyFrame()} title="Copy the frame at the playhead, full size, to paste anywhere (Ctrl+Shift+C)">
                <ClipboardCopy size={16} aria-hidden="true" />
                Copy frame
              </button>
            ) : null}
          </div>
        </form>
      </Panel>
      <Panel title="Render queue" className="area-queue">
        <RenderQueue jobs={jobs} />
      </Panel>
      <Panel title="Also for this video" className="area-extras">
        <h3 className="deliver__sub">Thumbnail</h3>
        <ThumbnailPanel name={fileName.trim() || defaultName} />
        <h3 className="deliver__sub">YouTube chapters</h3>
        <ChaptersPanel />
        <h3 className="deliver__sub">Subtitles</h3>
        <SubtitlesPanel name={fileName.trim() || defaultName} from={from} to={rangeTo} />
        <h3 className="deliver__sub">Other editors</h3>
        <InterchangePanel name={fileName.trim() || defaultName} />
      </Panel>
    </>
  );
}

/** Every export, waiting, running or done, with its result. */
function RenderQueue({ jobs }: { jobs: QueueJob[] }) {
  const waiting = jobs.filter((j) => j.state === "queued").length;
  const runningNow = jobs.some((j) => j.state === "running");
  const finished = jobs.some((j) => j.state !== "queued" && j.state !== "running");
  return (
    <div className="deliver__job" aria-live="polite">
      {jobs.length === 0 ? <p>No jobs yet. Export renders now; Add to queue keeps a job for later.</p> : null}
      <ol className="queue">
        {jobs.map((job) => (
          <li key={job.id} className={`queue__job queue__job--${job.state}`}>
            <div className="queue__head">
              <strong>{job.name}</strong>
              <span className="queue__label">{job.label}</span>
              {job.state !== "running" ? (
                <button type="button" className="btn btn-icon" aria-label={`Remove ${job.name}`} title="Remove from the list" onClick={() => removeJob(job.id)}>
                  ×
                </button>
              ) : null}
            </div>
            <JobBody job={job} />
          </li>
        ))}
      </ol>
      <div className="grade__actions">
        {waiting > 0 && !runningNow ? (
          <button type="button" className="btn btn-accent" onClick={() => void runQueue()}>
            Render {waiting} job{waiting === 1 ? "" : "s"}
          </button>
        ) : null}
        {finished ? (
          <button type="button" className="btn" onClick={clearFinished}>
            Clear finished
          </button>
        ) : null}
      </div>
      <NotifyToggle />
    </div>
  );
}

/** Ask for a desktop notification when an export ends while Framewright is in the background. */
function NotifyToggle() {
  const on = useExportAlerts((s) => s.notify);
  if (!canNotify()) return null;
  return (
    <label className="deliver__notify" title="The tab's title shows the progress either way">
      <input type="checkbox" checked={on} onChange={(e) => void setExportNotify(e.target.checked)} />
      Tell me when an export finishes, even in another tab
    </label>
  );
}

function JobBody({ job }: { job: QueueJob }) {
  switch (job.state) {
    case "queued":
      return <p>Waiting.</p>;
    case "cancelled":
      return <p>Cancelled.</p>;
    case "failed":
      return <p className="deliver__warn">Export failed: {job.reason}</p>;
    case "running":
      return (
        <>
          <p>
            {job.note}: {Math.round(job.progress * 100)}%{timeLeft(job.progress, performance.now() - job.started)}
          </p>
          <progress max={1} value={job.progress} aria-label={`Export progress of ${job.name}`} />
          <button type="button" className="btn" onClick={cancelRunning}>
            Cancel
          </button>
        </>
      );
    case "done": {
      const r = job.result;
      return (
        <>
          <p className="deliver__ok">
            {r.codec === "none" ? `${r.seconds.toFixed(1)} s of sound` : `${r.frames} frames at ${r.width}×${r.height}`} in {(job.ms / 1000).toFixed(1)} s ({speed(r.seconds, job.ms)}× real time).
          </p>
          {r.loudness ? (
            <p>
              Sound measured {lufs(r.loudness.measured)}, delivered at {lufs(r.loudness.result)}
              {r.loudness.limitedByPeak ? " (held back so peaks stay under -1 dB)" : ""}.
            </p>
          ) : null}
          {r.silent ? <p className="deliver__warn">This device has no audio encoder, so the file has no sound.</p> : null}
          {r.usedProxies > 0 ? (
            <p className="deliver__warn">
              {r.usedProxies} file(s) were not open this session, so their proxy was used. Import the originals again for full quality.
            </p>
          ) : null}
          {job.url ? (
            <a className="btn btn-accent" href={job.url} download={job.name}>
              Download {job.name}
            </a>
          ) : (
            <p>Saved where you chose.</p>
          )}
        </>
      );
    }
  }
}

/** " · about 2 min left", once there is enough progress to judge. */
export function timeLeft(progress: number, elapsedMs: number): string {
  if (progress < 0.03 || elapsedMs < 3000 || progress >= 1) return "";
  const left = (elapsedMs / progress) * (1 - progress) / 1000;
  if (left < 60) return ` · about ${Math.max(5, Math.round(left / 5) * 5)} s left`;
  const min = Math.round(left / 60);
  return min < 60 ? ` · about ${min} min left` : ` · about ${(left / 3600).toFixed(1)} h left`;
}

/** Which timeline to export, when the project has more than one. */
function TimelineChoice() {
  const session = useProject((s) => s.session);
  const seq = useDeliverTimeline((s) => s.seq);
  const view = useExportView();
  if (!session || !view) return null;
  const list = timelinesOf(session.rootView());
  if (list.length === 0) return null;
  const value = list.some((t) => t.id === seq) ? seq! : "";
  return (
    <label className="deliver__row">
      <span>Timeline</span>
      <select aria-label="Timeline" value={value} onChange={(e) => useDeliverTimeline.setState({ seq: e.target.value || null })}>
        <option value="">Timeline 1 (main)</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
