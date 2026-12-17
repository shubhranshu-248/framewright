import { useEffect, useRef, useState } from "react";
import { Grid3x3, Maximize, Pause, Play, Repeat, SkipBack, SkipForward, StepBack, StepForward } from "lucide-react";
import { timelineEnd } from "../../player/resolve";
import { useGoToTime } from "../../state/go-to-time";
import { openAutoCaptions } from "../../shell/AutoCaptions";
import { useMagnetic } from "../../state/magnetic";
import { TimelineZoom } from "./TimelineZoom";
import { useLinkedSelection } from "../../state/link";
import { useSnapping } from "../../state/snapping";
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
import { BeforeAfterButton, BeforeAfterOverlay } from "../../color/BeforeAfter";
import { useBeforeAfter } from "../../state/before-after";
import { ExposureButton, ExposureOverlay } from "../../color/Exposure";
import { useExposure } from "../../state/exposure";
import { PickOverlay } from "./PickOverlay";
import { usePickObject } from "../../state/pick-object";
import { LiveTimecode } from "../../player/live-time";
import { MasterMeter } from "../../player/MasterMeter";
import "../../styles/guides.css";
import { GUIDE_KINDS, guideShapes, titlesUnderPhoneUi, type GuideKind } from "../../state/guides";
import { useLinkedFiles } from "../../state/media-files";
import { useStoryboard } from "../../state/storyboard";
import { useSelection } from "../../state/selection";
import { TRACK_SIZE_NAMES, useTrackSize } from "../../state/track-size";
import type { RowSize } from "../../timeline/layout";
import "../../styles/track-size.css";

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
  const [player, setPlayer] = useState<Player | null>(null);
  const playing = usePlayback((s) => s.playing);
  const proxy = usePlayback((s) => s.proxy);
  const offline = usePlayback((s) => s.offline);
  const rate = usePlayback((s) => s.rate);
  const stepFrames = (n: number) => {
    const p = playerRef.current;
    if (!p || !view) return;
    const fps = view.fpsNum / view.fpsDen;
    void p.scrub(Math.max(0, (Math.round(p.time * fps) + n) / fps));
  };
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
    setPlayer(p);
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

  // Redraw the still frame when the project changes (edits, undo), or when
  // a missing file is linked (relink, or media unpacked from a ZIP).
  const linked = useLinkedFiles((s) => s.linked);
  useEffect(() => {
    if (active) playerRef.current?.refresh();
  }, [view, active, linked]);

  const picking = usePickObject((s) => s.clip !== null);
  const loop = useLoop((s) => s.on);
  const guides = useGuides((s) => s.on);
  const guideKind = useGuides((s) => s.kind);
  // The stills gallery's wipe shows only on the Color page.
  const wiping = useGallery((s) => s.wipe !== null) && page === "color";
  const comparing = useBeforeAfter((s) => s.at !== null) && page === "color";
  const zebras = useExposure((s) => s.on) && page === "color";
  // Where the canvas is drawn inside the viewer, for the guides on top of it.
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !(guides || wiping || comparing || zebras)) return;
    const measure = () => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [guides, wiping, comparing, zebras, cw, ch]);

  return (
    <div className="panel">
      <div className="panel__head">
        <strong>Program</strong>
        <LiveTimecode fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
        {proxy ? <span className="pool__badge pool__badge--ready">Proxy</span> : null}
        {page === "color" ? <BeforeAfterButton /> : null}
        {page === "color" ? <ExposureButton /> : null}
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
        {zebras && box ? <ExposureOverlay box={box} player={active ? player : null} /> : null}
        {comparing && box ? <BeforeAfterOverlay box={box} player={active ? player : null} /> : null}
        {picking && page === "edit" ? <PickOverlay canvas={canvas} /> : null}
        {guides && box ? <Guides box={box} kind={guideKind} /> : null}
        {guides && guideKind === "phone" && page === "edit" ? <PhoneCheck /> : null}
        {offline ? <p className="viewer__note">Media offline: import the file again to play this clip.</p> : null}
        <div className="transport">
          <span className="transport__side" />
          <span className="transport__main">
            <button type="button" className="icon-btn" aria-label="Go to start" title="Go to start (Home)" disabled={!view || view.tracks.length === 0} onClick={() => void playerRef.current?.seek(0)}>
              <SkipBack size={16} aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn" aria-label="Back one frame" title="Back one frame (←)" disabled={!view || view.tracks.length === 0} onClick={() => stepFrames(-1)}>
              <StepBack size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn--play"
              aria-label={playing || rate !== 0 ? "Pause" : "Play"}
              title={playing || rate !== 0 ? "Pause (Space)" : "Play (Space)"}
              disabled={!view || view.tracks.length === 0}
              onClick={() => playerRef.current?.toggle()}
            >
              {playing || rate !== 0 ? <Pause size={18} fill="currentColor" aria-hidden="true" /> : <Play size={18} fill="currentColor" className="transport__play-glyph" aria-hidden="true" />}
            </button>
            <button type="button" className="icon-btn" aria-label="Forward one frame" title="Forward one frame (→)" disabled={!view || view.tracks.length === 0} onClick={() => stepFrames(1)}>
              <StepForward size={16} aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn" aria-label="Go to end" title="Go to end (End)" disabled={!view || view.tracks.length === 0} onClick={() => view && void playerRef.current?.seek(timelineEnd(view))}>
              <SkipForward size={16} aria-hidden="true" />
            </button>
          </span>
          <span className="transport__side transport__side--end">
            <button
              type="button"
              className="icon-btn"
              aria-label="Loop"
              aria-pressed={loop}
              title="Loop: repeat the selected clips, or the whole timeline (Ctrl+/)"
              onClick={() => useLoop.getState().toggle()}
            >
              <Repeat size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Guides"
              aria-pressed={guides}
              title={`Guides: ${GUIDE_KINDS.find((g) => g.kind === guideKind)?.title ?? ""}`}
              onClick={() => useGuides.getState().toggle()}
            >
              <Grid3x3 size={16} aria-hidden="true" />
            </button>
            {guides ? (
              <select
                className="viewer__guide-kind"
                aria-label="Which guides"
                value={guideKind}
                onChange={(e) => useGuides.getState().setKind(e.target.value as GuideKind)}
              >
                {GUIDE_KINDS.map((g) => (
                  <option key={g.kind} value={g.kind} title={g.title}>
                    {g.label}
                  </option>
                ))}
              </select>
            ) : null}
            <button type="button" className="icon-btn" aria-label="Full screen" title="Full screen, Esc to leave (Ctrl+F)" onClick={() => toggleViewerFullscreen()}>
              <Maximize size={16} aria-hidden="true" />
            </button>
            {page !== "audio" ? <MasterMeter player={playerRef} active={active} /> : null}
          </span>
        </div>
      </div>
    </div>
  );
}

/** The chosen guides over the picture: safe frames, a thirds grid, or what phone apps cover. */
function Guides({ box, kind }: { box: { left: number; top: number; width: number; height: number }; kind: GuideKind }) {
  const W = box.width;
  const H = box.height;
  const arm = Math.min(W, H) * 0.03;
  return (
    <svg className={`viewer__guides viewer__guides--${kind}`} style={{ left: box.left, top: box.top, width: W, height: H }} aria-hidden="true">
      {guideShapes(kind).map((g, i) => {
        if (g.type === "frame") return <rect key={i} x={g.x * W} y={g.y * H} width={g.w * W} height={g.h * H} strokeDasharray={g.dashed ? "4 3" : undefined} />;
        if (g.type === "line") return <line key={i} x1={g.x1 * W} y1={g.y1 * H} x2={g.x2 * W} y2={g.y2 * H} />;
        if (g.type === "cross") return <path key={i} d={`M${g.x * W - arm} ${g.y * H}H${g.x * W + arm}M${g.x * W} ${g.y * H - arm}V${g.y * H + arm}`} />;
        return (
          <g key={i} className="viewer__cover">
            <rect x={g.x * W} y={g.y * H} width={g.w * W} height={g.h * H} />
            {g.label && g.h * H > 18 && g.w * W > 18 ? (
              <text
                x={(g.x + g.w / 2) * W}
                y={(g.y + g.h / 2) * H}
                textAnchor="middle"
                dominantBaseline="middle"
                // A narrow side strip reads top to bottom.
                transform={g.w * W < 80 ? `rotate(90 ${(g.x + g.w / 2) * W} ${(g.y + g.h / 2) * H})` : undefined}
              >
                {g.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/** With the phone guides on: say which titles the apps would cover, and move them clear in one step. */
function PhoneCheck() {
  const view = useProjectView();
  if (!view) return null;
  const hits = titlesUnderPhoneUi(view);
  if (!hits.length) return null;
  const fixes = hits.flatMap((h) => (h.fix ? [[h.clip, h.fix] as const] : []));
  const n = hits.length;
  return (
    <p className="viewer__note viewer__phone-note" role="status">
      {n === 1 ? "1 title is" : `${n} titles are`} under the app buttons.
      {fixes.length ? (
        <button
          type="button"
          className="btn btn--small"
          onClick={() => useProject.getState().session?.setTitles(fixes, fixes.length === 1 ? "Move title clear" : "Move titles clear")}
        >
          Move {fixes.length === 1 ? "it" : fixes.length === n ? "them" : `${fixes.length}`} clear
        </button>
      ) : (
        " Make the text smaller to fit."
      )}
    </p>
  );
}

/** The playhead's timecode, for the timeline header. */
export function TimelineTimecode() {
  const view = useProjectView();
  const magnetic = useMagnetic((s) => s.on);
  const snapping = useSnapping((s) => s.on);
  const linked = useLinkedSelection((s) => s.on);
  const trackSize = useTrackSize((s) => s.size);
  return (
    <>
      <button type="button" className="tl__goto" title="Go to a time (Ctrl+G)" aria-label="Playhead time: go to a time" onClick={() => useGoToTime.getState().set(true)}>
        <LiveTimecode fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
      </button>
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
        aria-pressed={snapping}
        aria-label="Snapping"
        title={snapping ? "Snapping: clips and edges stick to the playhead, markers, beats and other clips (Alt+N to turn off)" : "Snapping off: clips land on any frame (Alt+N to turn on)"}
        onClick={() => useSnapping.getState().toggle()}
      >
        Snap
      </button>
      <button
        type="button"
        className="tl__switch tl__magnet"
        aria-pressed={linked}
        aria-label="Linked selection"
        title={linked ? "Linked selection: a click picks a clip with its linked sound or picture, so they move together (click to pick parts alone)" : "Linked selection off: a click picks only that clip (click to pick linked clips together)"}
        onClick={() => useLinkedSelection.getState().set(!linked)}
      >
        Linked
      </button>
      <button
        type="button"
        className="tl__switch tl__magnet"
        title="Auto captions: turn the speech into captions on a new track (runs on this device)"
        onClick={() => openAutoCaptions("timeline")}
      >
        Captions
      </button>
      <button
        type="button"
        className="tl__switch tl__magnet"
        title="Storyboard: the clips as cards, to change their order by dragging"
        onClick={() => useStoryboard.getState().set(true, useSelection.getState().track)}
      >
        Storyboard
      </button>
      <select className="tl__size" aria-label="Track size" title="Track size: small rows fit more tracks, big ones show pictures and waveforms better" value={trackSize} onChange={(e) => useTrackSize.getState().set(e.target.value as RowSize)}>
        {(Object.keys(TRACK_SIZE_NAMES) as RowSize[]).map((k) => (
          <option key={k} value={k}>
            {TRACK_SIZE_NAMES[k]} tracks
          </option>
        ))}
      </select>
      <TimelineZoom />
    </>
  );
}
