import { useEffect, useState } from "react";
import { CLIP_LABELS, flicksToSeconds, secondsToFlicks, type ClipLabel, type MarkerView } from "@framewright/engine-wasm";
import { LABEL_COLOURS } from "../../timeline/labels";
import { addPastedChapters } from "../../state/chapter-paste";
import { addMarkerTitles } from "../../state/marker-titles";
import "../../styles/marker-notes.css";
import { useProject, useProjectView } from "../../state/project";
import { player } from "../../player/playback-store";
import { timelineEnd, timecode } from "../../player/resolve";
import { addMarkerAtPlayhead, addRangeMarkerFromInOut, splitAtMarkers, endMarkerAtPlayhead, markerEnd, markerToInOut, reviewNotes, reviewNotesText, youtubeChapters } from "../../state/markers";

/** Every marker: click the time to jump there, rename in place, colour it, add a review note, tick it done, remove. */
export function MarkerList() {
  const view = useProjectView();
  const markers = view?.markers ?? [];
  const [openOnly, setOpenOnly] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const notes = reviewNotes(markers);
  const open = reviewNotes(markers, true).length;
  const shown = openOnly ? reviewNotes(markers, true) : markers;
  return (
    <div className="markers">
      <div className="markers__head">
        <strong>Markers</strong>
        <button type="button" className="btn btn--small" disabled={!view} onClick={() => addMarkerAtPlayhead()}>
          + Marker (M)
        </button>
        <button type="button" className="btn btn--small" disabled={!view} title="A marker over the stretch between In and Out (Shift+Alt+M)" onClick={() => addRangeMarkerFromInOut()}>
          + Range
        </button>
        <button type="button" className="btn btn--small" disabled={!view || markers.length === 0} title="Cut every clip at every marker, and at the end of each range (Ctrl+Alt+M)" onClick={() => splitAtMarkers()}>
          Split at markers
        </button>
        <button type="button" className="btn btn--small" disabled={!view} aria-expanded={pasting} title="Turn a chapter list (a YouTube description, show notes) into markers" onClick={() => setPasting((v) => !v)}>
          Paste chapters
        </button>
      </div>
      {pasting ? (
        <div className="markers__paste">
          <textarea
            rows={4}
            value={pasted}
            aria-label="Chapter list to add as markers"
            placeholder={"00:00 Intro\n01:05 Setup\n4:00-4:30 Demo"}
            autoFocus
            onChange={(e) => setPasted(e.target.value)}
          />
          <button
            type="button"
            className="btn btn--small btn-accent"
            disabled={!pasted.trim()}
            onClick={() => {
              if (addPastedChapters(pasted) > 0) {
                setPasted("");
                setPasting(false);
              }
            }}
          >
            Add as markers
          </button>
        </div>
      ) : null}
      {markers.some((m) => m.name.trim()) ? (
        <div className="markers__titles" role="group" aria-label="Chapter titles">
          <span>Titles from markers:</span>
          <button type="button" className="btn btn--small" title="A name strip at the bottom left at each named marker, on a new track" onClick={() => addMarkerTitles("lower")}>
            Name strip
          </button>
          <button type="button" className="btn btn--small" title="Big words in the middle at each named marker, on a new track" onClick={() => addMarkerTitles("card")}>
            Big card
          </button>
        </div>
      ) : null}
      {notes.length > 0 ? (
        <div className="markers__notes" role="group" aria-label="Review notes">
          <label title="Show only the markers with a note not yet ticked done">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open notes ({open} of {notes.length})
          </label>
          <button
            type="button"
            className="btn btn--small"
            title="Copy every note with its time, to send to whoever is reviewing"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(reviewNotesText(markers))
                .then(() => useProject.setState({ notice: `Copied ${notes.length} note${notes.length === 1 ? "" : "s"}` }))
                .catch(() => useProject.setState({ notice: "Could not copy: the browser blocked the clipboard" }))
            }
          >
            Copy notes
          </button>
        </div>
      ) : null}
      {markers.length === 0 ? (
        <p className="pool__empty">Press M to mark a moment. Markers become YouTube chapters on the Deliver page; add a note to one to keep a list of things to fix.</p>
      ) : (
        <ol className="markers__list">
          {shown.map((m) => (
            <MarkerRow key={m.id} marker={m} fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
          ))}
        </ol>
      )}
    </div>
  );
}

const COLOUR_ORDER: readonly (ClipLabel | "")[] = ["", ...CLIP_LABELS];

function MarkerRow({ marker, fpsNum, fpsDen }: { marker: MarkerView; fpsNum: number; fpsDen: number }) {
  const [name, setName] = useState(marker.name);
  const [note, setNote] = useState(marker.note ?? "");
  const [editing, setEditing] = useState(false);
  useEffect(() => setName(marker.name), [marker.name]);
  useEffect(() => setNote(marker.note ?? ""), [marker.note]);
  const session = () => useProject.getState().session;
  const commit = () => {
    if (name !== marker.name) session()?.setMarker(marker.id, marker.at, name);
  };
  const meta = (colour: ClipLabel | "", text: string, done: boolean) => {
    try {
      session()?.setMarkerNote(marker.id, colour, text, done);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const colour = marker.colour ?? "";
  const nextColour = COLOUR_ORDER[(COLOUR_ORDER.indexOf(colour) + 1) % COLOUR_ORDER.length]!;
  const secs = flicksToSeconds(marker.at);
  const at = timecode(secs, fpsNum, fpsDen);
  return (
    <li className={marker.done ? "markers__row markers__row--done" : "markers__row"}>
      <button
        type="button"
        className="markers__colour"
        style={colour ? { background: LABEL_COLOURS[colour].hex } : undefined}
        aria-label={`Marker colour: ${colour ? LABEL_COLOURS[colour].name : "default"}`}
        title={`Colour: ${colour ? LABEL_COLOURS[colour].name : "default"} (click for ${nextColour ? LABEL_COLOURS[nextColour].name : "default"})`}
        onClick={() => meta(nextColour, marker.note ?? "", !!marker.done)}
      />
      <span className="markers__when">
      <button type="button" className="timecode markers__time" title="Go to this marker" onClick={() => void player()?.seek(secs)}>
        {at}
      </button>
      {marker.length ? (
        <button type="button" className="btn btn--small markers__range" title="Set In and Out to this range" aria-label={`Set In and Out to the range at ${at}`} onClick={() => markerToInOut(marker)}>
          {(markerEnd(marker) - secs).toFixed(1)} s
        </button>
      ) : null}
      </span>
      <input
        value={name}
        aria-label={`Name of the marker at ${at}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setName(marker.name);
        }}
      />
      <button type="button" className={marker.note ? "btn btn--small markers__has-note" : "btn btn--small"} aria-expanded={editing} aria-label={`Note on the marker at ${at}`} title={marker.note ? "Edit the note" : "Add a note (a review comment, a thing to fix)"} onClick={() => setEditing((v) => !v)}>
        ✎
      </button>
      <button type="button" className="btn btn--small" aria-label={`End the marker at ${at} at the playhead`} title={marker.length ? "Make it end at the playhead (at or before its start: a point marker again)" : "Make it a range that ends at the playhead"} onClick={() => endMarkerAtPlayhead(marker)}>
        ⇥
      </button>
      <label className="markers__done" title="Done: the note has been dealt with">
        <input type="checkbox" checked={!!marker.done} aria-label={`Done: marker at ${at}`} onChange={(e) => meta(colour, marker.note ?? "", e.target.checked)} />
      </label>
      <button type="button" className="btn btn--small" aria-label={`Remove marker ${marker.name}`} onClick={() => session()?.deleteMarker(marker.id)}>
        ✕
      </button>
      {editing ? (
        <textarea
          className="markers__note"
          value={note}
          rows={3}
          maxLength={2000}
          placeholder="What to change here, for you or whoever edits next"
          aria-label={`Note text: marker at ${at}`}
          autoFocus
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => {
            if (note !== (marker.note ?? "")) meta(colour, note, !!marker.done);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setNote(marker.note ?? "");
              setEditing(false);
            }
          }}
        />
      ) : marker.note ? (
        <p className="markers__note-text" onClick={() => setEditing(true)}>
          {marker.note}
        </p>
      ) : null}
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
