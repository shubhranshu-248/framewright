import { CLIP_LABELS, type ClipLabel, type ClipView } from "@framewright/engine-wasm";
import { LABEL_COLOURS } from "../../timeline/labels";
import { useProject } from "../../state/project";
import { useSelection } from "../../state/selection";
import "../../styles/clip-label.css";

/** Every clip in the project with this label, in timeline order. */
export function clipsLabelled(view: { tracks: readonly { clips: readonly ClipView[] }[] }, label: ClipLabel): string[] {
  return view.tracks.flatMap((t) => t.clips.filter((c) => c.label === label).map((c) => c.id));
}

/** Colour swatches for the selected clips, and a way to select every clip of a colour. */
export function ClipLabelRow({ clip, onEdit }: { clip: ClipView; onEdit: (fn: () => void) => void }) {
  const set = (label: ClipLabel | "") => {
    const ids = useSelection.getState().clips;
    onEdit(() => useProject.getState().session?.setClipLabel(ids.includes(clip.id) ? ids : [clip.id], label));
  };
  const selectSame = () => {
    const view = useProject.getState().session?.view();
    if (!view || !clip.label) return;
    const ids = clipsLabelled(view, clip.label);
    useSelection.getState().selectMany(ids);
    useProject.setState({ notice: `Selected ${ids.length} ${LABEL_COLOURS[clip.label].name.toLowerCase()} clip${ids.length === 1 ? "" : "s"}` });
  };
  return (
    <div className="inspector__row clip-label">
      <span>Colour</span>
      <div className="clip-label__swatches" role="radiogroup" aria-label="Clip colour">
        <button type="button" role="radio" aria-checked={!clip.label} aria-label="No colour" title="No colour" className="clip-label__swatch clip-label__swatch--none" onClick={() => set("")} />
        {CLIP_LABELS.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={clip.label === l}
            aria-label={LABEL_COLOURS[l].name}
            title={LABEL_COLOURS[l].name}
            className="clip-label__swatch"
            style={{ background: LABEL_COLOURS[l].hex }}
            onClick={() => set(l)}
          />
        ))}
        {clip.label ? (
          <button type="button" className="btn btn--small clip-label__same" title="Select every clip with this colour" onClick={selectSame}>
            Select all
          </button>
        ) : null}
      </div>
    </div>
  );
}
