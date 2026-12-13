import { useEffect, useState } from "react";
import type { ClipView, ProjectView, SequenceView } from "@framewright/engine-wasm";
import { useProject } from "../../state/project";
import { breakSelectedCompound, openCompound } from "../../state/compound";
import { ClipLabelRow } from "./ClipLabel";

/**
 * The Inspector for a compound clip: what it holds, a way in, a way to
 * break it apart, and the opacity and volume it adds on top of its clips.
 * Colour, motion and effects belong to the clips inside.
 */
export function CompoundInspector({ view, clip, seq, count }: { view: ProjectView; clip: ClipView; seq: SequenceView; count: number }) {
  const [name, setName] = useState(seq.name);
  const [opacity, setOpacity] = useState(Math.round(clip.opacity / 10));
  const [db, setDb] = useState(clip.volumeMb / 100);
  useEffect(() => setName(seq.name), [seq.id, seq.name]);
  useEffect(() => setOpacity(Math.round(clip.opacity / 10)), [clip.id, clip.opacity]);
  useEffect(() => setDb(clip.volumeMb / 100), [clip.id, clip.volumeMb]);
  const session = () => useProject.getState().session;
  const tryEdit = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const clips = seq.tracks.reduce((n, t) => n + t.clips.length, 0);
  const uses = [...view.tracks, ...(view.sequences ?? []).flatMap((s) => s.tracks)].reduce((n, t) => n + t.clips.filter((c) => c.media === seq.media).length, 0);
  const commitName = () => {
    const next = name.trim();
    if (!next || next === seq.name) return setName(seq.name);
    tryEdit(() => session()?.renameSequence(seq.id, next));
  };
  const commitOpacity = () => {
    if (opacity * 10 !== clip.opacity) tryEdit(() => session()?.setClipOpacity(clip.id, opacity * 10));
  };
  const commitDb = () => {
    const mb = Math.round(db * 100);
    if (mb !== clip.volumeMb) tryEdit(() => session()?.setClipVolume(clip.id, mb));
  };
  return (
    <div className="inspector">
      <p className="inspector__name">Compound clip</p>
      <p className="inspector__hint">
        {clips} clip{clips === 1 ? "" : "s"} on {seq.tracks.length} track{seq.tracks.length === 1 ? "" : "s"}
        {uses > 1 ? `, used ${uses} times: edits inside show in every copy` : ""}. Trim, split and move it like any clip.
      </p>
      {count > 1 ? <p className="inspector__hint">{count} clips selected. These settings are for the last one you picked.</p> : null}
      <label className="inspector__row">
        <span>Name</span>
        <input
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(seq.name);
          }}
        />
      </label>
      <div className="inspector__row compound__actions">
        <button type="button" className="btn btn--small" title="Edit the clips inside (double-click the clip; Esc comes back out)" onClick={() => openCompound(clip.id)}>
          Open
        </button>
        <button type="button" className="btn btn--small" title="Put its clips back on the timeline where it is (Shift+Alt+G)" onClick={() => breakSelectedCompound()}>
          Break apart
        </button>
      </div>
      <ClipLabelRow clip={clip} onEdit={tryEdit} />
      <label className="inspector__row">
        <span>Opacity</span>
        <input type="range" min={0} max={100} value={opacity} aria-label="Compound clip opacity" onChange={(e) => setOpacity(Number(e.target.value))} onPointerUp={commitOpacity} onKeyUp={commitOpacity} onBlur={commitOpacity} />
        <output>{opacity}%</output>
      </label>
      <label className="inspector__row">
        <span>Volume</span>
        <input type="range" min={-60} max={12} step={0.5} value={db} aria-label="Compound clip volume" onChange={(e) => setDb(Number(e.target.value))} onPointerUp={commitDb} onKeyUp={commitDb} onBlur={commitDb} />
        <output>{db > 0 ? "+" : ""}{db.toFixed(1)} dB</output>
      </label>
    </div>
  );
}
