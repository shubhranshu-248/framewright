import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftToLine, ArrowRightToLine, BetweenVerticalStart, Clapperboard, ListEnd, Pause, Play, Replace, Star } from "lucide-react";
import { favouritesOf, saveFavourite } from "../../state/favourites";
import { mediaUse, mediaUseText } from "../../state/used-ranges";
import "../../styles/used-ranges.css";
import { Favourites } from "./Favourites";
import { flicksToSeconds, secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { playbackSource } from "../../state/media-files";
import { Player, type PlayerState } from "../../player/player";
import { timecode } from "../../player/resolve";
import { usePlayback } from "../../player/playback-store";
import { useSelection } from "../../state/selection";
import { markedRange, useSource } from "../../state/source";

const PREVIEW_MAX_WIDTH = 960;

/**
 * Source viewer (P3-07): plays one file from the media pool on its own, so
 * you can mark the part you want (I and O) and put just that on the
 * timeline: Insert at the playhead or Append at the end. It reuses the
 * program player on a one-clip timeline made for the file.
 */
export function SourceViewer() {
  const view = useProjectView();
  const { media: mediaId, markIn, markOut, mark } = useSource();
  const media = view?.media.find((m) => m.id === mediaId) ?? null;
  const used = useMemo(() => (view && mediaId ? mediaUse(view).get(mediaId) : undefined), [view, mediaId]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const [state, setState] = useState<PlayerState>({ t: 0, playing: false, proxy: false, offline: false, renderer: null, rate: 0 });
  const length = media ? flicksToSeconds(media.duration) : 0;
  const width = view?.width ?? 1920;
  const height = view?.height ?? 1080;
  const scale = Math.min(1, PREVIEW_MAX_WIDTH / width);
  const cw = Math.round(width * scale);
  const ch = Math.round(height * scale);

  // A one-clip timeline holding the whole file.
  const sourceView = useMemo<ProjectView | null>(() => {
    if (!view || !media) return null;
    const clip = { id: "source", media: media.id, start: 0, sourceIn: 0, duration: media.duration, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, freeze: !!media.still };
    return {
      ...view,
      tracks: [
        ...(media.hasVideo ? [{ id: "sv", kind: "video" as const, name: "V", clips: [clip] }] : []),
        ...(media.hasAudio && !media.hasVideo ? [{ id: "sa", kind: "audio" as const, name: "A", clips: [clip] }] : []),
      ],
    };
  }, [view?.media, media?.id]);
  const viewRef = useRef(sourceView);
  viewRef.current = sourceView;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !media) return;
    const p = new Player(
      el,
      () => viewRef.current,
      playbackSource,
      (id) => useProject.getState().session?.view().media.find((m) => m.id === id)?.fingerprint ?? null,
    );
    player.current = p;
    const off = p.subscribe(setState);
    // Show the first frame at once (match frame seeks elsewhere below).
    if (!useSource.getState().seek) void p.seek(0);
    return () => {
      off();
      p.dispose();
      player.current = null;
    };
  }, [media?.id, cw, ch]);

  // Match frame: park where the timeline asked, once the player is up.
  const seek = useSource((s) => s.seek);
  useEffect(() => {
    if (seek && player.current) void player.current.seek(seek.at);
  }, [seek, media?.id]);

  // Playing the source pauses the program, and the other way round.
  useEffect(() => usePlayback.subscribe((s) => s.playing && player.current?.pause()), []);

  const fps = view ? view.fpsNum / view.fpsDen : 30;
  const tc = (secs: number) => timecode(secs, view?.fpsNum ?? 30, view?.fpsDen ?? 1);
  const range = markedRange(markIn, markOut, length);

  function place(where: "insert" | "overwrite" | "append") {
    const session = useProject.getState().session;
    if (!session || !media) return;
    const kind = media.hasVideo ? "video" : "audio";
    const v = session.view();
    const target = useSelection.getState().track;
    let track = v.tracks.find((t) => t.id === target && t.kind === kind) ?? v.tracks.find((t) => t.kind === kind);
    try {
      const id = track?.id ?? session.addTrack(kind, kind === "video" ? "V1" : "A1");
      track = session.view().tracks.find((t) => t.id === id)!;
      const at =
        where === "append"
          ? track.clips.reduce((end, c) => Math.max(end, c.start + c.duration), 0)
          : secondsToFlicks(usePlayback.getState().t);
      const from = secondsToFlicks(range.from);
      const len = secondsToFlicks(range.to - range.from);
      const clip = where === "append" ? session.insertClip(id, media.id, at, from, len) : session.placeSource(id, media.id, at, from, len, where === "overwrite");
      useSelection.getState().select(clip);
      const done = where === "append" ? "Appended" : where === "overwrite" ? "Overwrote with" : "Inserted";
      useProject.setState({ notice: `${done} ${media.name} (${tc(range.to - range.from)})${where === "insert" ? "; everything after it moved later" : ""}` });
    } catch (e) {
      useProject.setState({ notice: `Could not place the clip: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  function onKey(e: React.KeyboardEvent) {
    if (!media || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "i" || k === "o") {
      e.preventDefault();
      e.stopPropagation();
      mark(k === "i" ? "in" : "out", e.shiftKey ? null : state.t);
    } else if ((e.key === "," || e.key === ".") && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      place(e.key === "," ? "insert" : "overwrite");
    } else if (k === "b" && !e.shiftKey && (markIn !== null || markOut !== null)) {
      e.preventDefault();
      e.stopPropagation();
      saveFavourite(media.id, range.from, range.to);
    } else if (k === " ") {
      e.preventDefault();
      e.stopPropagation();
      player.current?.toggle();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 1 : 1 / fps;
      void player.current?.seek(Math.max(0, Math.min(length, state.t + (e.key === "ArrowLeft" ? -step : step))));
    }
  }

  return (
    <div className="panel area-source" onKeyDown={onKey}>
      <div className="panel__head">
        <strong>Source</strong>
        <span className="timecode">{tc(state.t)}</span>
        {media ? <span className="source__name">{media.name}</span> : null}
      </div>
      <div className="panel__body viewer viewer--program" tabIndex={-1}>
        {media ? (
          <>
            <canvas ref={canvas} width={cw} height={ch} className="viewer__canvas" aria-label="Source viewer" tabIndex={0} />
            {state.offline ? <p className="viewer__note">Media offline: relink it in the Media panel.</p> : null}
            <div className="source__controls">
              <div className="source__bar">
                <input
                  type="range"
                  min={0}
                  max={length}
                  step={1 / fps}
                  value={state.t}
                  aria-label="Source position"
                  onChange={(e) => void player.current?.seek(Number(e.target.value))}
                />
                {used ? (
                  <span className="source__used" aria-hidden="true" title={mediaUseText(used)}>
                    {used.ranges.map(([a, b]) => (
                      <span key={a} style={{ left: `${a * 100}%`, width: `${Math.max(0.5, (b - a) * 100)}%` }} />
                    ))}
                  </span>
                ) : null}
                {markIn !== null || markOut !== null ? (
                  <span
                    className="source__range"
                    aria-hidden="true"
                    style={{ left: `${(range.from / length) * 100}%`, width: `${((range.to - range.from) / length) * 100}%` }}
                  />
                ) : null}
              </div>
              <div className="transport source__transport">
                <span className="transport__side">
                  <button type="button" className="icon-btn" aria-label="Mark In" title="Mark In (I)" aria-pressed={markIn !== null} onClick={() => mark("in", state.t)}>
                    <ArrowRightToLine size={16} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Mark Out" title="Mark Out (O)" aria-pressed={markOut !== null} onClick={() => mark("out", state.t)}>
                    <ArrowLeftToLine size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Favourite"
                    title="Keep the marked part as a favourite, to find it again in one click (B)"
                    disabled={markIn === null && markOut === null}
                    onClick={() => saveFavourite(media.id, range.from, range.to)}
                  >
                    <Star size={16} aria-hidden="true" />
                  </button>
                </span>
                <span className="transport__main">
                  <button
                    type="button"
                    className="icon-btn icon-btn--play"
                    aria-label={state.playing ? "Pause source" : "Play source"}
                    title={state.playing ? "Pause (Space)" : "Play (Space)"}
                    onClick={() => player.current?.toggle()}
                  >
                    {state.playing ? <Pause size={18} fill="currentColor" aria-hidden="true" /> : <Play size={18} fill="currentColor" className="transport__play-glyph" aria-hidden="true" />}
                  </button>
                </span>
                <span className="transport__side transport__side--end source__place">
                  <button type="button" className="btn btn-ghost" title="Put the marked part at the timeline playhead and push everything after it later (,)" onClick={() => place("insert")}>
                    <BetweenVerticalStart size={15} aria-hidden="true" />
                    Insert
                  </button>
                  <button type="button" className="btn btn-ghost" title="Put the marked part at the timeline playhead, replacing what is under it on that track (.)" onClick={() => place("overwrite")}>
                    <Replace size={15} aria-hidden="true" />
                    Overwrite
                  </button>
                  <button type="button" className="btn-accent" title="Put the marked part after the last clip" onClick={() => place("append")}>
                    <ListEnd size={15} aria-hidden="true" />
                    Append
                  </button>
                </span>
              </div>
              {markIn !== null || markOut !== null ? (
                <p className="source__marks">
                  <span>In <span className="timecode">{tc(range.from)}</span></span>
                  <span>Out <span className="timecode">{tc(range.to)}</span></span>
                  <span>Length <span className="timecode">{tc(range.to - range.from)}</span></span>
                </p>
              ) : null}
              <Favourites list={favouritesOf(view, media.id)} tc={tc} />
            </div>
          </>
        ) : (
          <div className="empty-state">
            <Clapperboard size={28} aria-hidden="true" />
            <strong>No clip in the source viewer</strong>
            <span>Click a clip in Media to watch it here. Mark In (I) and Out (O), then Insert or Append the part you want.</span>
          </div>
        )}
      </div>
    </div>
  );
}
