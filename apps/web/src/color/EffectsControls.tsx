import { useEffect, useState } from "react";
import { NO_EFFECTS, type ClipEffects, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";
import { FILM_LOOKS, NO_LOOK } from "./film-looks";

const SLIDERS = [
  ["blur", "Blur", "Soften the whole picture"],
  ["sharpen", "Sharpen", "Bring out fine detail"],
  ["vignette", "Vignette", "Darken the corners to draw the eye in"],
  ["glow", "Glow", "Let the bright parts bloom into their surroundings"],
  ["grain", "Grain", "Film grain that moves from frame to frame"],
] as const;

/** Blur, sharpen, vignette, glow, grain and film looks for the clip under the playhead. */
export function EffectsControls({ clip }: { clip: ClipView }) {
  const saved = clip.effects ?? NO_EFFECTS;
  const [draft, setDraft] = useState<ClipEffects>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved.blur, saved.sharpen, saved.vignette, saved.glow, saved.grain]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (fx: ClipEffects) => {
    try {
      useProject.getState().session?.setClipEffects(clip.id, fx);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (SLIDERS.some(([f]) => (draft[f] ?? 0) !== (saved[f] ?? 0))) apply(draft);
  };
  return (
    <div className="keyer">
      <h3 className="deliver__sub">Effects</h3>
      <label className="inspector__row" title="Sets the grade, curves and effects together; undo takes it off in one step">
        <span>Film look</span>
        <select
          aria-label="Film look"
          value=""
          onChange={(e) => {
            const id = e.target.value;
            const look = id === "none" ? { ...NO_LOOK, label: "No look" } : FILM_LOOKS.find((l) => l.id === id);
            if (!look) return;
            try {
              useProject.getState().session?.applyLook(clip.id, look, `Film look: ${look.label}`);
            } catch (err) {
              useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          <option value="">Apply a look…</option>
          {FILM_LOOKS.map((l) => (
            <option key={l.id} value={l.id} title={l.hint}>
              {l.label}
            </option>
          ))}
          <option value="none">Clear (neutral grade, no effects)</option>
        </select>
        <span />
      </label>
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
