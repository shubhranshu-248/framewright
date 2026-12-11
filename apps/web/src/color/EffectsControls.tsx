import { useEffect, useState } from "react";
import { NO_EFFECTS, type ClipEffects, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";

const SLIDERS = [
  ["blur", "Blur", "Soften the whole picture"],
  ["sharpen", "Sharpen", "Bring out fine detail"],
  ["vignette", "Vignette", "Darken the corners to draw the eye in"],
] as const;

/** Blur, sharpen and vignette for the clip under the playhead. */
export function EffectsControls({ clip }: { clip: ClipView }) {
  const saved = clip.effects ?? NO_EFFECTS;
  const [draft, setDraft] = useState<ClipEffects>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved.blur, saved.sharpen, saved.vignette]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (fx: ClipEffects) => {
    try {
      useProject.getState().session?.setClipEffects(clip.id, fx);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (draft.blur !== saved.blur || draft.sharpen !== saved.sharpen || draft.vignette !== saved.vignette) apply(draft);
  };
  return (
    <div className="keyer">
      <h3 className="deliver__sub">Effects</h3>
      {SLIDERS.map(([field, label, hint]) => (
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
            onDoubleClick={() => apply({ ...draft, [field]: 0 })}
          />
          <output className="timecode">{Math.round(draft[field] / 10)}%</output>
        </label>
      ))}
    </div>
  );
}
