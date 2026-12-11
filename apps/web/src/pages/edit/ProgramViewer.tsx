import { useEffect, useRef } from "react";
import { useProject, useProjectView } from "../../state/project";
import { playbackSource } from "../../state/media-files";
import { Player } from "../../player/player";
import { attachPlayer, usePlayback } from "../../player/playback-store";
import { timecode } from "../../player/resolve";
import { useView } from "../../state/view";
import type { PageId } from "../registry";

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
  const { t, playing, proxy, offline, rate } = usePlayback();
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

  const tc = timecode(t, view?.fpsNum ?? 30, view?.fpsDen ?? 1);
  return (
    <div className="panel">
      <div className="panel__head">
        <strong>Program</strong>
        <span className="timecode">{tc}</span>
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
        </div>
      </div>
    </div>
  );
}

/** The playhead's timecode, for the timeline header. */
export function TimelineTimecode() {
  const view = useProjectView();
  const t = usePlayback((s) => s.t);
  return <span className="timecode">{timecode(t, view?.fpsNum ?? 30, view?.fpsDen ?? 1)}</span>;
}
