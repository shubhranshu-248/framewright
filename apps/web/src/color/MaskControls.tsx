import { useEffect, useState } from "react";
import { DEFAULT_MASK, type ClipMask, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";

const SLIDERS = [
  ["x", "Across", 0, 1000, "Where the shape's centre sits, left to right"],
  ["y", "Down", 0, 1000, "Where the shape's centre sits, top to bottom"],
  ["width", "Width", 1, 1000, "Shape width, as a share of the picture"],
  ["height", "Height", 1, 1000, "Shape height, as a share of the picture"],
  ["feather", "Feather", 0, 500, "Soft edge inside the shape"],
] as const;

/** Rectangle or ellipse mask for the clip under the playhead (8.3). */
export function MaskControls({ clip }: { clip: ClipView }) {
  const saved = clip.mask ?? null;
  const [draft, setDraft] = useState<ClipMask | null>(saved);
  useEffect(() => setDraft(saved), [clip.id, JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (m: ClipMask | null) => {
    try {
      useProject.getState().session?.setClipMask(clip.id, m);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (draft && JSON.stringify(draft) !== JSON.stringify(saved)) apply(draft);
  };

  return (
    <div className="keyer">
      <h3 className="deliver__sub">Mask</h3>
      <div className="inspector__row keyer__row">
        <span>Shape</span>
        <div className="keyer__buttons" role="group" aria-label="Mask shape">
          <button type="button" className="btn" aria-pressed={!saved} onClick={() => saved && apply(null)}>
            Off
          </button>
          <button type="button" className="btn" aria-pressed={saved?.shape === "rect"} onClick={() => apply({ ...(saved ?? DEFAULT_MASK), shape: "rect" })}>
            Rectangle
          </button>
          <button type="button" className="btn" aria-pressed={saved?.shape === "ellipse"} onClick={() => apply({ ...(saved ?? DEFAULT_MASK), shape: "ellipse" })}>
            Ellipse
          </button>
        </div>
      </div>
      {draft ? (
        <>
          {SLIDERS.map(([field, label, min, max, hint]) => (
            <label key={field} className="inspector__row" title={hint}>
              <span>{label}</span>
              <input
                type="range"
                min={min}
                max={max}
                step={5}
                aria-label={`Mask ${label.toLowerCase()}`}
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}
                onPointerUp={commit}
                onKeyUp={commit}
              />
              <output className="timecode">{Math.round(draft[field] / 10)}%</output>
            </label>
          ))}
          <label className="inspector__row">
            <span>Invert</span>
            <input type="checkbox" checked={draft.invert} onChange={(e) => apply({ ...draft, invert: e.target.checked })} />
            <span />
          </label>
        </>
      ) : null}
      <p className="inspector__hint">Keeps the picture inside the shape and lets the tracks below show around it; Invert cuts the shape out instead. The mask moves with the clip's position, size and rotation.</p>
    </div>
  );
}
