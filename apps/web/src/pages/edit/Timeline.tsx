import { flicksToSeconds } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { player, usePlayback } from "../../player/playback-store";
import { timelineEnd } from "../../player/resolve";
import { useSelection } from "../../state/selection";

const PX_PER_SEC = 24;

/**
 * A plain DOM timeline so edits can be seen and checked now. The engine's
 * GPU timeline replaces it in P3; the data and edit calls stay the same.
 */
export function Timeline() {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  const setSelected = useSelection((s) => s.select);
  const targetTrack = useSelection((s) => s.track);
  const setTarget = useSelection((s) => s.target);
  const t = usePlayback((s) => s.t);
  if (!view) return <p className="pool__empty">Loading the engine…</p>;
  if (view.tracks.length === 0) return <p className="pool__empty">Double-click a clip in Media to add it here.</p>;
  const names = new Map(view.media.map((m) => [m.id, m.name]));
  const end = timelineEnd(view);

  function scrub(e: React.PointerEvent<HTMLElement>) {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    void player()?.seek(Math.max(0, x / PX_PER_SEC));
  }

  function remove(ripple: boolean) {
    const s = useProject.getState().session;
    if (!s || !selected) return;
    if (ripple) s.rippleDelete(selected);
    else s.deleteClip(selected);
    setSelected(null);
  }

  return (
    <div
      className="tl"
      tabIndex={0}
      aria-label="Timeline"
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          remove(e.shiftKey);
        }
      }}
    >
      <div className="tl__track tl__track--ruler">
        <button
          type="button"
          className="tl__label tl__add"
          title="Add a video track"
          aria-label="Add a video track"
          onClick={() => {
            const id = useProject.getState().session?.addNextTrack("video");
            if (id) setTarget(id);
          }}
        >
          +V
        </button>
        <div
          className="tl__ruler"
          aria-label="Timeline ruler: click or drag to move the playhead"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) scrub(e);
          }}
        >
          {Array.from({ length: Math.ceil(end) + 6 }, (_, s) => (
            <span key={s} className={`tl__tick${s % 5 === 0 ? " tl__tick--major" : ""}`} style={{ left: s * PX_PER_SEC }}>
              {s % 5 === 0 ? `${s}s` : ""}
            </span>
          ))}
          <div className="tl__playhead" style={{ left: t * PX_PER_SEC }} aria-hidden="true" />
        </div>
      </div>
      {view.tracks.map((track) => (
        <div key={track.id} className={`tl__track tl__track--${track.kind}`}>
          <button
            type="button"
            className="tl__label"
            aria-pressed={targetTrack === track.id}
            title="Target track: double-clicked media goes here"
            onClick={() => setTarget(targetTrack === track.id ? null : track.id)}
          >
            {track.name}
          </button>
          <div
            className="tl__lane"
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return;
              const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
              void player()?.seek(x / PX_PER_SEC);
            }}
          >
            <div className="tl__playhead" style={{ left: t * PX_PER_SEC }} aria-hidden="true" />
            {track.clips.map((c) => (
              <button
                key={c.id}
                type="button"
                className="tl__clip"
                aria-pressed={selected === c.id}
                style={{
                  left: flicksToSeconds(c.start) * PX_PER_SEC,
                  width: Math.max(4, flicksToSeconds(c.duration) * PX_PER_SEC),
                }}
                onPointerDown={() => setSelected(c.id)}
              >
                {names.get(c.media) ?? "clip"}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
