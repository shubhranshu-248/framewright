import { useEffect, useState } from "react";
import { COLOUR_LIST_ID } from "../state/recent-colours";
import { GREEN_KEY, type ChromaKey, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";
import { ColourDropper } from "../pages/edit/ColourDropper";

/** A blue screen with the same settings as the green default. */
const BLUE_KEY: ChromaKey = { ...GREEN_KEY, color: 0x0047bb };

export function hexOf(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

const SLIDERS = [
  ["tolerance", "Tolerance", "How far from the screen colour still counts as screen"],
  ["softness", "Softness", "Width of the soft edge around what is keyed out"],
  ["spill", "Spill", "How much screen colour to take out of hair and edges"],
] as const;

/** Green or blue screen removal for the clip under the playhead. */
export function KeyControls({ clip }: { clip: ClipView }) {
  const saved = clip.key ?? null;
  const [draft, setDraft] = useState<ChromaKey | null>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved?.color, saved?.tolerance, saved?.softness, saved?.spill]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (k: ChromaKey | null) => {
    try {
      useProject.getState().session?.setClipKey(clip.id, k);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (draft && JSON.stringify(draft) !== JSON.stringify(saved)) apply(draft);
  };

  return (
    <div className="keyer">
      <h3 className="deliver__sub">Chroma key</h3>
      <div className="inspector__row keyer__row">
        <span>Screen</span>
        <div className="keyer__buttons" role="group" aria-label="Chroma key">
          <button type="button" className="btn" aria-pressed={!saved} onClick={() => saved && apply(null)}>
            Off
          </button>
          <button type="button" className="btn" aria-pressed={saved?.color === GREEN_KEY.color} onClick={() => apply({ ...(saved ?? GREEN_KEY), color: GREEN_KEY.color })}>
            Green
          </button>
          <button type="button" className="btn" aria-pressed={saved?.color === BLUE_KEY.color} onClick={() => apply({ ...(saved ?? BLUE_KEY), color: BLUE_KEY.color })}>
            Blue
          </button>
          <input
            type="color" list={COLOUR_LIST_ID}
            aria-label="Key colour"
            title="Pick the exact screen colour"
            value={hexOf(draft?.color ?? GREEN_KEY.color)}
            onChange={(e) => apply({ ...(saved ?? GREEN_KEY), color: parseInt(e.target.value.slice(1), 16) })}
          />
          <ColourDropper label="key colour" onPick={(hex) => apply({ ...(saved ?? GREEN_KEY), color: parseInt(hex.slice(1), 16) })} />
        </div>
      </div>
      {draft
        ? SLIDERS.map(([field, label, hint]) => (
            <label key={field} className="inspector__row" title={hint}>
              <span>{label}</span>
              <input
                type="range"
                min={0}
                max={1000}
                step={10}
                aria-label={label}
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}
                onPointerUp={commit}
                onKeyUp={commit}
              />
              <output className="timecode">{Math.round(draft[field] / 10)}%</output>
            </label>
          ))
        : null}
      <p className="inspector__hint">Makes the screen colour see-through so the tracks below show. Put the keyed clip on a track above the background.</p>
    </div>
  );
}
