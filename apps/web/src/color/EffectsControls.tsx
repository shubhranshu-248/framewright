import { useEffect, useState } from "react";
import { NO_EFFECTS, type ClipEffects, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";
import { LevelKeyButtons, commitLevel, useLevelKeys } from "../pages/edit/LevelKeys";
import { FILM_LOOKS, NO_LOOK } from "./film-looks";

const SLIDERS = [
  ["blur", "Blur", "Soften the whole picture"],
  ["sharpen", "Sharpen", "Bring out fine detail"],
  ["vignette", "Vignette", "Darken the corners to draw the eye in"],
  ["glow", "Glow", "Let the bright parts bloom into their surroundings"],
  ["grain", "Grain", "Film grain that moves from frame to frame"],
] as const;

/** Denoise, blur, sharpen, vignette, glow, grain and film looks for the clip under the playhead. */
export function EffectsControls({ clip }: { clip: ClipView }) {
  const saved = clip.effects ?? NO_EFFECTS;
  const [draft, setDraft] = useState<ClipEffects>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved.blur, saved.sharpen, saved.vignette, saved.glow, saved.grain, saved.denoise]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (fx: ClipEffects) => {
    try {
      useProject.getState().session?.setClipEffects(clip.id, fx);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if ((draft.denoise ?? 0) !== (saved.denoise ?? 0) || SLIDERS.some(([f]) => (draft[f] ?? 0) !== (saved[f] ?? 0))) apply(draft);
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
      <label className="inspector__row" title="Smooths grainy low-light footage while keeping edges sharp. Runs before the other effects.">
        <span>Denoise</span>
        <input
          type="range"
          min={0}
          max={1000}
          step={10}
          aria-label="Denoise"
          value={draft.denoise ?? 0}
          onChange={(e) => setDraft({ ...draft, denoise: Number(e.target.value) })}
          onPointerUp={commit}
          onKeyUp={commit}
          onDoubleClick={() => apply({ ...draft, denoise: 0 })}
        />
        <output className="timecode">{Math.round((draft.denoise ?? 0) / 10)}%</output>
        <span />
      </label>
      {SLIDERS.map(([field, label, hint]) => (
        <EffectSlider key={field} clip={clip} field={field} label={label} hint={hint} draft={draft} setDraft={setDraft} commit={commit} apply={apply} />
      ))}
    </div>
  );
}

function tryEdit(fn: () => void) {
  try {
    fn();
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** One effect amount: fixed, or keyframed (◆) so it changes over the clip. */
function EffectSlider({
  clip,
  field,
  label,
  hint,
  draft,
  setDraft,
  commit,
  apply,
}: {
  clip: ClipView;
  field: (typeof SLIDERS)[number][0];
  label: string;
  hint: string;
  draft: ClipEffects;
  setDraft: (fx: ClipEffects) => void;
  commit: () => void;
  apply: (fx: ClipEffects) => void;
}) {
  const k = useLevelKeys(clip, field);
  const [live, setLive] = useState<number | null>(null);
  const value = k.animated ? (live ?? k.value) : draft[field];
  const save = (v: number) => {
    setLive(null);
    if (k.animated) commitLevel(clip, field, k, v, () => undefined, tryEdit);
    else commit();
  };
  return (
    <label className="inspector__row" title={k.animated ? `${hint}. Keyframed: changes save a keyframe at the playhead.` : hint}>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={1000}
        step={10}
        aria-label={label}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (k.animated) setLive(v);
          else setDraft({ ...draft, [field]: v });
        }}
        onPointerUp={() => save(value)}
        onKeyUp={() => save(value)}
        onDoubleClick={() => (k.animated ? save(0) : apply({ ...draft, [field]: 0 }))}
      />
      <output className="timecode">{Math.round(value / 10)}%</output>
      <LevelKeyButtons clip={clip} level={field} state={k} value={value} onEdit={tryEdit} />
    </label>
  );
}
