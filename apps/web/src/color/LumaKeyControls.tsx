import { useEffect, useState } from "react";
import { KEY_OUT_BLACK, KEY_OUT_WHITE, type ClipView, type LumaKey } from "@framewright/engine-wasm";
import { useProject } from "../state/project";

const SLIDERS = [
  ["low", "Darkest kept", 0, 1000, "Anything darker than this becomes see-through"],
  ["high", "Brightest kept", 0, 1000, "Anything brighter than this becomes see-through"],
  ["softness", "Softness", 0, 500, "Width of the soft edge around what is keyed out"],
] as const;

const same = (a: LumaKey | null, b: Readonly<LumaKey>) => !!a && a.low === b.low && a.high === b.high;

/** Luma key for the clip under the playhead: drop the black or white around overlays (8.3). */
export function LumaKeyControls({ clip }: { clip: ClipView }) {
  const saved = clip.lumaKey ?? null;
  const [draft, setDraft] = useState<LumaKey | null>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved?.low, saved?.high, saved?.softness]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (k: LumaKey | null) => {
    try {
      useProject.getState().session?.setClipLumaKey(clip.id, k);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (draft && JSON.stringify(draft) !== JSON.stringify(saved)) apply(draft);
  };
  const change = (field: keyof LumaKey, v: number) => {
    if (!draft) return;
    const k = { ...draft, [field]: v };
    if (field === "low" && k.low > k.high) k.high = k.low;
    if (field === "high" && k.high < k.low) k.low = k.high;
    setDraft(k);
  };

  return (
    <div className="keyer">
      <h3 className="deliver__sub">Luma key</h3>
      <div className="inspector__row keyer__row">
        <span>Key out</span>
        <div className="keyer__buttons" role="group" aria-label="Luma key">
          <button type="button" className="btn" aria-pressed={!saved} onClick={() => saved && apply(null)}>
            Off
          </button>
          <button type="button" className="btn" aria-pressed={same(saved, KEY_OUT_BLACK)} onClick={() => apply({ ...KEY_OUT_BLACK })}>
            Black
          </button>
          <button type="button" className="btn" aria-pressed={same(saved, KEY_OUT_WHITE)} onClick={() => apply({ ...KEY_OUT_WHITE })}>
            White
          </button>
        </div>
      </div>
      {draft
        ? SLIDERS.map(([field, label, min, max, hint]) => (
            <label key={field} className="inspector__row" title={hint}>
              <span>{label}</span>
              <input
                type="range"
                min={min}
                max={max}
                step={5}
                aria-label={`Luma key ${label.toLowerCase()}`}
                value={draft[field]}
                onChange={(e) => change(field, Number(e.target.value))}
                onPointerUp={commit}
                onKeyUp={commit}
              />
              <output className="timecode">{Math.round(draft[field] / 10)}%</output>
            </label>
          ))
        : null}
      <p className="inspector__hint">Makes the dark (or bright) parts of the clip see-through, so light leaks, fire, sparks or smoke shot on black, or ink and logos on white, sit over the tracks below.</p>
    </div>
  );
}
