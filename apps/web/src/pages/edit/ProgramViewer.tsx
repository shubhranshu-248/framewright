import { useEffect, useRef, useState } from "react";
import { openAutoCaptions } from "../../shell/AutoCaptions";
import { useMagnetic } from "../../state/magnetic";
import "../../styles/magnetic.css";
import { useProject, useProjectView } from "../../state/project";
import { playbackSource } from "../../state/media-files";
import { Player } from "../../player/player";
import { attachPlayer, usePlayback } from "../../player/playback-store";
import { useView } from "../../state/view";
import type { PageId } from "../registry";
import { currentLoop, toggleViewerFullscreen, useGuides, useLoop } from "../../state/loop";
import { useGallery } from "../../state/gallery";
import { WipeOverlay } from "../../color/Gallery";
import { PickOverlay } from "./PickOverlay";
import { usePickObject } from "../../state/pick-object";
import { LiveTimecode } from "../../player/live-time";

/** Longest canvas side for preview; full resolution is for export only. */
const PREVIEW_MAX_WIDTH = 1280;

/**
 * The timeline's picture. Pages stay mounted, so the Edit and Color pages each
 * have one; only the viewer on the page showing drives the shared playhead,
 * and it picks up where the other left off.
 */
export function ProgramViewer({ page = "edit", onPlayer }: { page?: PageId; onPlayer?: (p: Player | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useView((s) => s.page === page);
  const view = useProjectView();
  const playerRef = useRef<Player | null>(null);
  const playing = usePlayback((s) => s.playing);
  const proxy = usePlayback((s) => s.proxy);
  const offline = usePlayback((s) => s.offline);
  const rate = usePlayback((s) => s.rate);
  const width = view?.width ?? 1920;
  const height = view?.height ?? 1080;
  const scale = Math.min(1, PREVIEW_MAX_WIDTH / width);
  const cw = Math.round(width * scale);
  const ch = Math.round(height * scale);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const p = new Player(
      el,
      () => useProject.getState().session?.view() ?? null,
      playbackSource,
      (mediaId) => useProject.getState().session?.view().media.find((m) => m.id === mediaId)?.fingerprint ?? null,
    );
    p.setLoop(currentLoop);
    playerRef.current = p;
    onPlayer?.(p);
    return () => {
      onPlayer?.(null);
      p.dispose();
      playerRef.current = null;
    };
  }, [cw, ch, onPlayer]);

  useEffect(() => {
    const p = playerRef.current;
    if (!p || !active) return;
    void p.seek(usePlayback.getState().t);
    const detach = attachPlayer(p);
    return () => {
      p.pause();
      detach();
    };
  }, [active, cw, ch]);

  // Redraw the still frame when the project changes (edits, undo).
  useEffect(() => {
    if (active) playerRef.current?.refresh();
  }, [view, active]);

  const picking = usePickObject((s) => s.clip !== null);
  const loop = useLoop((s) => s.on);
  const guides = useGuides((s) => s.on);
  // The stills gallery's wipe shows only on the Color page.
  const wiping = useGallery((s) => s.wipe !== null) && page === "color";
  // Where the canvas is drawn inside the viewer, for the guides on top of it.
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !(guides || wiping)) return;
    const measure = () => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [guides, wiping, cw, ch]);

  return (
    <div className="panel">
      <div className="panel__head">
        <strong>Program</strong>
        <LiveTimecode fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
        {proxy ? <span className="pool__badge pool__badge--ready">Proxy</span> : null}
        {rate !== 0 && rate !== 1 ? (
          <span className="pool__badge" aria-label={`Shuttle ${rate < 0 ? "backwards " : ""}${Math.abs(rate)} times speed`}>
            {rate < 0 ? "◀ " : "▶ "}
            {Math.abs(rate)}×
          </span>
        ) : null}
      </div>
      <div className="panel__body viewer viewer--program">
        <canvas ref={canvas} width={cw} height={ch} className="viewer__canvas" aria-label="Program viewer" />
        {wiping && box ? <WipeOverlay box={box} /> : null}
        {picking && page === "edit" ? <PickOverlay canvas={canvas} /> : null}
        {guides && box ? <SafeGuides box={box} /> : null}
        {offline ? <p className="viewer__note">Media offline: import the file again to play this clip.</p> : null}
        <div className="transport">
          <button
            type="button"
            className="btn"
            aria-label={playing || rate !== 0 ? "Pause" : "Play"}
            disabled={!view || view.tracks.length === 0}
            onClick={() => playerRef.current?.toggle()}
          >
            {playing || rate !== 0 ? "❚❚" : "▶"}
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={loop}
            title="Loop: repeat the selected clips, or the whole timeline (Ctrl+/)"
            onClick={() => useLoop.getState().toggle()}
          >
            ⟲
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={guides}
            title="Safe areas: action safe (93%) and title safe (90%), with the centre"
            onClick={() => useGuides.getState().toggle()}
          >
            ⊡
          </button>
          <button type="button" className="btn" title="Full screen (Ctrl+F); Esc to leave" onClick={() => toggleViewerFullscreen()}>
            ⛶
          </button>
        </div>
      </div>
    </div>
  );
}

/** Action-safe (93%) and title-safe (90%) frames and a centre cross over the picture. */
function SafeGuides({ box }: { box: { left: number; top: number; width: number; height: number } }) {
  const inset = (f: number) => ({ x: (box.width * (1 - f)) / 2, y: (box.height * (1 - f)) / 2, w: box.width * f, h: box.height * f });
  const action = inset(0.93);
  const title = inset(0.9);
  const cx = box.width / 2;
  const cy = box.height / 2;
  const arm = Math.min(box.width, box.height) * 0.03;
  return (
    <svg className="viewer__guides" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} aria-hidden="true">
      <rect x={action.x} y={action.y} width={action.w} height={action.h} />
      <rect x={title.x} y={title.y} width={title.w} height={title.h} strokeDasharray="4 3" />
      <path d={`M${cx - arm} ${cy}H${cx + arm}M${cx} ${cy - arm}V${cy + arm}`} />
    </svg>
  );
}

/** The playhead's timecode, for the timeline header. */
export function TimelineTimecode() {
  const view = useProjectView();
  const magnetic = useMagnetic((s) => s.on);
  return (
    <>
      <LiveTimecode fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
      <button
        type="button"
        className="tl__switch tl__magnet"
        aria-pressed={magnetic}
        aria-label="Magnetic timeline"
        title={magnetic ? "Magnetic: dragged clips insert, Delete closes the gap, edges ripple (N to turn off; Alt for the other way)" : "Free: clips move anywhere and leave gaps (N for magnetic)"}
        onClick={() => useMagnetic.getState().set(!magnetic)}
      >
        Magnetic
      </button>
      <button
        type="button"
        className="tl__switch tl__magnet"
        title="Auto captions: turn the speech into captions on a new track (runs on this device)"
        onClick={() => openAutoCaptions("timeline")}
      >
        Captions
      </button>
    </>
  );
}
