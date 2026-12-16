import { useEffect, useMemo, useRef, useState } from "react";
import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import { useProjectView } from "../state/project";
import { useMediaCache } from "../state/media-cache";
import { useSelection } from "../state/selection";
import { player } from "../player/playback-store";
import { formatDuration } from "../pages/edit/time";
import { applyStoryboard, cards, moveCard, storyboardTrack, storyboardTracks, useStoryboard } from "../state/storyboard";
import "../styles/storyboard.css";

/** Timeline > Storyboard: the clips of a video track as cards to put in a new order. */
export function StoryboardDialog() {
  const open = useStoryboard((s) => s.open);
  const wanted = useStoryboard((s) => s.track);
  const live = useProjectView();
  const view = open ? live : null;
  const thumbs = useMediaCache((s) => s.thumbs);
  const dialog = useRef<HTMLDialogElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const track = useMemo(() => (view ? storyboardTrack(view, wanted) : null), [view, wanted]);
  const tracks = useMemo(() => (view ? storyboardTracks(view) : []), [view]);
  const list = useMemo(() => (track ? cards(track) : []), [track]);
  const fp = useMemo(() => new Map(view?.media.map((m) => [m.id, m]) ?? []), [view]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => useStoryboard.getState().set(false);
  const move = (from: number, to: number) => {
    if (!track || from === to) return;
    applyStoryboard(
      track.id,
      moveCard(
        list.map((c) => c.id),
        from,
        to,
      ),
    );
  };
  const gaps = list.some((c, i) => i > 0 && c.start > list[i - 1]!.start + list[i - 1]!.duration);
  const total = list.reduce((s, c) => s + c.duration, 0) / FLICKS_PER_SECOND;

  return (
    <dialog ref={dialog} className="help storyboard" aria-labelledby="storyboard-title" onClose={close}>
      <div className="help__head">
        <h2 id="storyboard-title">Storyboard</h2>
        {tracks.length > 1 && track ? (
          <select value={track.id} aria-label="Track" onChange={(e) => useStoryboard.getState().set(true, e.target.value)}>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        ) : null}
        <button type="button" className="btn" onClick={close} aria-label="Close">
          ×
        </button>
      </div>
      {!track ? (
        <p className="muted">Put some clips on the timeline first. They show up here as cards to rearrange.</p>
      ) : (
        <>
          <p className="muted storyboard__hint">
            Drag a card, or use its arrows, to change when it plays. Titles sitting over a clip move with it. {gaps ? "Gaps between clips close up when you move one." : ""}
            {track.locked ? " This track is locked." : ""}
          </p>
          <ol className="storyboard__cards" aria-label={`Clips on ${track.name}`}>
            {list.map((c, i) => {
              const m = fp.get(c.media);
              const text = c.title?.text;
              const cls = ["storyboard__card", drag === i ? "storyboard__card--drag" : "", over === i && drag !== null && drag !== i ? "storyboard__card--over" : "", c.disabled ? "storyboard__card--off" : ""].filter(Boolean).join(" ");
              return (
                <li
                  key={c.id}
                  className={cls}
                  draggable={!track.locked}
                  data-card={c.id}
                  onDragStart={(e) => {
                    setDrag(i);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c.id);
                  }}
                  onDragOver={(e) => {
                    if (drag === null) return;
                    e.preventDefault();
                    setOver(i);
                  }}
                  onDragLeave={() => setOver((o) => (o === i ? null : o))}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drag !== null) move(drag, i);
                    setDrag(null);
                    setOver(null);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                >
                  <button
                    type="button"
                    className="storyboard__pic"
                    title="Show this clip in the viewer"
                    onClick={() => {
                      useSelection.getState().select(c.id);
                      void player()?.seek(c.start / FLICKS_PER_SECOND);
                    }}
                  >
                    {text !== undefined ? <span className="storyboard__title">{text || "Title"}</span> : m && thumbs[m.fingerprint] ? <img src={thumbs[m.fingerprint]} alt="" /> : <span className="storyboard__noimg" aria-hidden="true" />}
                    <span className="storyboard__num">{i + 1}</span>
                  </button>
                  <span className="storyboard__name" title={m?.name ?? text ?? ""}>
                    {text !== undefined ? "Title" : (m?.name ?? "Clip")}
                  </span>
                  <span className="storyboard__row">
                    <button type="button" className="btn btn--small btn--ghost" aria-label={`Move clip ${i + 1} earlier`} disabled={i === 0 || track.locked} onClick={() => move(i, i - 1)}>
                      ◀
                    </button>
                    <span className="muted timecode">{formatDuration(c.duration / FLICKS_PER_SECOND)}</span>
                    <button type="button" className="btn btn--small btn--ghost" aria-label={`Move clip ${i + 1} later`} disabled={i === list.length - 1 || track.locked} onClick={() => move(i, i + 1)}>
                      ▶
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="muted storyboard__foot">
            {list.length} clip{list.length === 1 ? "" : "s"}, {formatDuration(total)}. Ctrl+Z puts the last move back.
          </p>
        </>
      )}
    </dialog>
  );
}
