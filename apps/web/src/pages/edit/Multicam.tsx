import { useEffect, useMemo, useRef, useState } from "react";
import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import { player, usePlayback } from "../../player/playback-store";
import { playbackSource } from "../../state/media-files";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";
import { ANGLES_MAX, angleAt, anglesOf, programClips, spanOf, useMulticam, withCut, type Angle } from "../../state/multicam";
import { angleLevels, speakerCuts } from "../../state/multicam-auto";
import "../../styles/multicam.css";
import { useUiTime } from "../../player/live-time";

/** Open the multicam viewer on the selected clips. */
export function openMulticam(): void {
  const view = useProject.getState().session?.view();
  if (!view) return;
  const angles = anglesOf(view, useSelection.getState().clips);
  if (angles.length < 2) {
    useProject.setState({ notice: "Select two or more camera clips (at normal direction) to cut between them" });
    return;
  }
  useMulticam.setState({ open: true, angles: angles.map((a) => a.clip.id), cuts: [] });
}

const PREVIEW_W = 320;

/** Decodes small frames of one angle; one request at a time, the newest wins. */
class AnglePreview {
  private sink: Promise<{ getCanvas(t: number): Promise<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null>; dispose(): void } | null>;
  private busy = false;
  private want: { t: number | null } | null = null;
  constructor(
    fingerprint: string,
    private draw: (c: HTMLCanvasElement | OffscreenCanvas | null) => void,
  ) {
    this.sink = (async () => {
      const src = await playbackSource(fingerprint);
      if (!src) return null;
      const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
      const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        input.dispose();
        return null;
      }
      const h = Math.max(8, Math.round(PREVIEW_W / (track.displayWidth / track.displayHeight)));
      const sink = new CanvasSink(track, { width: PREVIEW_W, height: h, fit: "contain", poolSize: 2 });
      return { getCanvas: (t: number) => sink.getCanvas(t), dispose: () => input.dispose() };
    })().catch(() => null);
  }
  show(t: number | null): void {
    this.want = { t };
    if (!this.busy) void this.pump();
  }
  private async pump(): Promise<void> {
    this.busy = true;
    try {
      const sink = await this.sink;
      while (this.want) {
        const { t } = this.want;
        this.want = null;
        this.draw(t === null || !sink ? null : ((await sink.getCanvas(t).catch(() => null))?.canvas ?? null));
      }
    } finally {
      this.busy = false;
    }
  }
  dispose(): void {
    void this.sink.then((s) => s?.dispose());
  }
}

export function MulticamPanel() {
  const { open, angles: ids, cuts } = useMulticam();
  const [wideAngle, setWideAngle] = useState("");
  const view = useProjectView();
  const t = useUiTime();
  const playing = usePlayback((s) => s.playing);
  const angles: Angle[] = useMemo(() => (view && open ? anglesOf(view, ids) : []), [view, open, ids]);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const previews = useRef<AnglePreview[]>([]);
  const key = angles.map((a) => a.clip.media).join(",");
  const frameSecs = view ? view.fpsDen / view.fpsNum : 1 / 30;

  useEffect(() => {
    if (!view || !open) return;
    previews.current = angles.map((a, i) => {
      const fp = view.media.find((m) => m.id === a.clip.media)?.fingerprint ?? "";
      return new AnglePreview(fp, (src) => {
        const c = canvases.current[i];
        const ctx = c?.getContext("2d");
        if (!c || !ctx) return;
        ctx.fillStyle = "#0d0e10";
        ctx.fillRect(0, 0, c.width, c.height);
        if (src) ctx.drawImage(src, 0, 0, c.width, c.height);
      });
    });
    return () => {
      for (const p of previews.current) p.dispose();
      previews.current = [];
    };
  }, [open, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the playhead (a few times a second while playing is plenty).
  const last = useRef(0);
  useEffect(() => {
    if (!open) return;
    const now = performance.now();
    if (playing && now - last.current < 120) return;
    last.current = now;
    angles.forEach((a, i) => {
      const at = t * FLICKS_PER_SECOND;
      const inside = at >= a.clip.start && at < a.clip.start + a.clip.duration;
      const src = (a.clip.sourceIn + ((at - a.clip.start) * (a.clip.speed ?? 1000)) / 1000) / FLICKS_PER_SECOND;
      previews.current[i]?.show(inside ? src : null);
    });
  }, [t, open, playing, angles]);

  const cutTo = (angle: number) => {
    if (angle >= angles.length) return;
    const at = player()?.time ?? t;
    useMulticam.setState((s) => ({ cuts: withCut(s.cuts, { at, angle }, frameSecs) }));
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= ANGLES_MAX) {
        e.preventDefault();
        e.stopPropagation();
        cutTo(n - 1);
      } else if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!open || !view) return null;
  const close = () => useMulticam.setState({ open: false, cuts: [] });
  const live = angleAt(cuts, t + frameSecs / 2);
  const [s, e] = spanOf(angles);
  const make = () => {
    const session = useProject.getState().session;
    if (!session) return;
    const frame = Math.round((FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum);
    const clips = programClips(angles, cuts, frame);
    try {
      session.importTimeline({ tracks: [{ kind: "video", name: "Multicam", clips }], markers: [], label: "Multicam cut" });
      const n = clips.length;
      useProject.setState({ notice: `Multicam cut made: ${n} shot${n === 1 ? "" : "s"} on a new top track` });
      close();
    } catch (err) {
      useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
    }
  };
  const follow = async () => {
    const wide = wideAngle === "" ? undefined : Number(wideAngle);
    useProject.setState({ notice: "Listening to each angle…" });
    try {
      const { monoOf } = await import("../../state/silences");
      const media = new Map(view.media.map((m) => [m.id, m]));
      const levels = await angleLevels(angles, s, e, (id) => media.get(id), monoOf);
      if (!levels.some((l) => l.some((v) => v > -100))) throw new Error("none of the angles has its own sound");
      const found = speakerCuts(levels, s, { wide });
      useMulticam.setState({ cuts: found });
      useProject.setState({ notice: `Followed the speaker: ${found.length} shot${found.length === 1 ? "" : "s"}. Check them, then Make the cut.` });
    } catch (err) {
      useProject.setState({ notice: `Could not follow the speaker: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  const cols = angles.length <= 4 ? 2 : 3;
  return (
    <div className="multicam" role="dialog" aria-label="Multicam">
      <div className="multicam__head">
        <strong>Multicam</strong>
        <span className="muted">
          {playing ? "Recording: press 1-" + angles.length + " or click an angle to cut" : "Play, then press 1-" + angles.length + " or click an angle to cut"}
        </span>
        <button type="button" className="btn btn--ghost" aria-label="Close multicam" onClick={close}>
          ×
        </button>
      </div>
      <div className="multicam__grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {angles.map((a, i) => (
          <button
            key={a.clip.id}
            type="button"
            className={`multicam__angle${live === i ? " multicam__angle--live" : ""}`}
            aria-pressed={live === i}
            aria-label={`Angle ${i + 1}: ${a.name}`}
            onClick={() => cutTo(i)}
          >
            <canvas
              ref={(el) => {
                canvases.current[i] = el;
              }}
              width={PREVIEW_W}
              height={180}
            />
            <span className="multicam__label timecode">
              {i + 1} · {a.name}
            </span>
          </button>
        ))}
      </div>
      <div className="multicam__strip" aria-label="Cuts" title="Recorded cuts along the angles' span">
        {cuts.map((c, i) => (
          <span key={i} className="multicam__mark" style={{ left: `${(100 * (c.at - s)) / Math.max(1e-6, e - s)}%` }}>
            {c.angle + 1}
          </span>
        ))}
        <span className="multicam__head-pos" style={{ left: `${Math.min(100, Math.max(0, (100 * (t - s)) / Math.max(1e-6, e - s)))}%` }} />
      </div>
      <div className="multicam__foot">
        <span className="muted">
          {cuts.length} cut{cuts.length === 1 ? "" : "s"}
        </span>
        <select className="multicam__wide" aria-label="Wide shot" title="Angle to show when nobody is clearly talking" value={wideAngle} onChange={(ev) => setWideAngle(ev.target.value)}>
          <option value="">No wide shot</option>
          {angles.map((a, i) => (
            <option key={a.clip.id} value={i}>
              Wide: {i + 1} · {a.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" title="Cut to whichever angle's microphone is clearly loudest (each camera or person needs their own sound)" onClick={() => void follow()}>
          Follow the speaker
        </button>
        <button type="button" className="btn" disabled={!cuts.length} onClick={() => useMulticam.setState({ cuts: [] })}>
          Clear
        </button>
        <button type="button" className="btn btn--primary" onClick={make} title="Lay the cut on a new top video track, picture only (one undo step)">
          Make the cut
        </button>
      </div>
    </div>
  );
}
