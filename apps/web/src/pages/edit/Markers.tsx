import { useEffect, useState } from "react";
import { flicksToSeconds, secondsToFlicks, type MarkerView } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { player } from "../../player/playback-store";
import { timelineEnd, timecode } from "../../player/resolve";
import { addMarkerAtPlayhead, youtubeChapters } from "../../state/markers";

/** Every marker: click the time to jump there, rename in place, remove. */
export function MarkerList() {
  const view = useProjectView();
  const markers = view?.markers ?? [];
  return (
    <div className="markers">
      <div className="markers__head">
        <strong>Markers</strong>
        <button type="button" className="btn btn--small" disabled={!view} onClick={() => addMarkerAtPlayhead()}>
          + Marker (M)
        </button>
      </div>
      {markers.length === 0 ? (
        <p className="pool__empty">Press M to mark a moment. Markers become YouTube chapters on the Deliver page.</p>
      ) : (
        <ol className="markers__list">
          {markers.map((m) => (
            <MarkerRow key={m.id} marker={m} fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
          ))}
        </ol>
      )}
    </div>
  );
}

function MarkerRow({ marker, fpsNum, fpsDen }: { marker: MarkerView; fpsNum: number; fpsDen: number }) {
  const [name, setName] = useState(marker.name);
  useEffect(() => setName(marker.name), [marker.name]);
  const session = () => useProject.getState().session;
  const commit = () => {
    if (name !== marker.name) session()?.setMarker(marker.id, marker.at, name);
  };
  const secs = flicksToSeconds(marker.at);
  return (
    <li className="markers__row">
      <button type="button" className="timecode markers__time" title="Go to this marker" onClick={() => void player()?.seek(secs)}>
        {timecode(secs, fpsNum, fpsDen)}
      </button>
      <input
        value={name}
        aria-label={`Name of the marker at ${timecode(secs, fpsNum, fpsDen)}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setName(marker.name);
        }}
      />
      <button type="button" className="btn btn--small" aria-label={`Remove marker ${marker.name}`} onClick={() => session()?.deleteMarker(marker.id)}>
        ✕
      </button>
    </li>
  );
}

/** Deliver page: the markers as YouTube chapters, ready to paste into a description. */
export function ChaptersPanel() {
  const view = useProjectView();
  const [copied, setCopied] = useState(false);
  if (!view) return null;
  const markers = view.markers ?? [];
  const end = timelineEnd(view);
  const { text, problems } = youtubeChapters(markers, end);
  const addStart = () => useProject.getState().session?.addMarker(secondsToFlicks(0), "Intro");
  return (
    <div className="chapters">
      <p className="inspector__hint">Each marker becomes a chapter. Paste the list into the video's YouTube description.</p>
      <textarea readOnly value={text} rows={Math.min(12, Math.max(3, markers.length))} aria-label="YouTube chapters" className="chapters__text" />
      {problems.length > 0 ? (
        <ul className="chapters__problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      <div className="grade__actions">
        <button
          type="button"
          className="btn"
          disabled={!text}
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy chapters"}
        </button>
        {markers.length > 0 && Math.floor(flicksToSeconds(markers[0]!.at)) !== 0 ? (
          <button type="button" className="btn" onClick={addStart}>
            Add "Intro" at 00:00
          </button>
        ) : null}
      </div>
    </div>
  );
}
