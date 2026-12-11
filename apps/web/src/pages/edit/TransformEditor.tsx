import { useEffect, useState } from "react";
import { IDENTITY_TRANSFORM, type ClipView, type Transform } from "@framewright/engine-wasm";
import { player } from "../../player/playback-store";
import { useProject } from "../../state/project";

interface Control {
  key: keyof Transform;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Shown value from the stored one. */
  show: (v: number) => string;
}

const pct = (v: number) => `${(v / 10).toFixed(1)}%`;

/** Slider ranges cover everyday use; the engine allows more (see TRANSFORM_RANGE). */
export const TRANSFORM_CONTROLS: Control[] = [
  { key: "x", label: "Position X", min: -1000, max: 1000, step: 5, show: pct },
  { key: "y", label: "Position Y", min: -1000, max: 1000, step: 5, show: pct },
  { key: "scale", label: "Size", min: 10, max: 4000, step: 10, show: pct },
  { key: "rotation", label: "Rotation", min: -1800, max: 1800, step: 5, show: (v) => `${(v / 10).toFixed(1)}°` },
  { key: "cropLeft", label: "Crop left", min: 0, max: 450, step: 5, show: pct },
  { key: "cropRight", label: "Crop right", min: 0, max: 450, step: 5, show: pct },
  { key: "cropTop", label: "Crop top", min: 0, max: 450, step: 5, show: pct },
  { key: "cropBottom", label: "Crop bottom", min: 0, max: 450, step: 5, show: pct },
];

function same(a: Transform, b: Transform): boolean {
  return (Object.keys(IDENTITY_TRANSFORM) as (keyof Transform)[]).every((k) => a[k] === b[k]);
}

/**
 * Position, size, rotation and crop of a video clip. Dragging previews in the
 * viewer; releasing saves one undo step. Double-click a slider to reset it.
 */
export function TransformEditor({ clip, onEdit }: { clip: ClipView; onEdit: (fn: () => void) => void }) {
  const saved = clip.transform ?? IDENTITY_TRANSFORM;
  const [draft, setDraft] = useState<Transform>(saved);
  useEffect(() => setDraft(clip.transform ?? IDENTITY_TRANSFORM), [clip.id, clip.transform]);
  useEffect(() => () => player()?.previewTransform(null, null), [clip.id]);

  const change = (next: Transform) => {
    setDraft(next);
    player()?.previewTransform(clip.id, next);
  };
  const commit = (next: Transform = draft) => {
    player()?.previewTransform(null, null);
    if (same(next, saved)) return;
    onEdit(() => useProject.getState().session?.setClipTransform(clip.id, next));
  };

  return (
    <fieldset className="transform">
      <legend>Transform</legend>
      {TRANSFORM_CONTROLS.map((c) => (
        <label key={c.key} className="inspector__row">
          <span>{c.label}</span>
          <input
            type="range"
            min={c.min}
            max={c.max}
            step={c.step}
            value={draft[c.key]}
            onChange={(e) => change({ ...draft, [c.key]: Number(e.target.value) })}
            onPointerUp={() => commit()}
            onKeyUp={() => commit()}
            onDoubleClick={() => {
              const next = { ...draft, [c.key]: IDENTITY_TRANSFORM[c.key] };
              setDraft(next);
              commit(next);
            }}
            title="Double-click to reset"
          />
          <output className="timecode">{c.show(draft[c.key])}</output>
        </label>
      ))}
      <div className="grade__actions">
        <button type="button" className="btn" disabled={same(draft, IDENTITY_TRANSFORM)} onClick={() => commit({ ...IDENTITY_TRANSFORM })}>
          Reset
        </button>
        <button
          type="button"
          className="btn"
          title="Quarter size in the top-right corner"
          onClick={() => commit({ ...IDENTITY_TRANSFORM, scale: 300, x: 330, y: 320 })}
        >
          Picture in picture
        </button>
      </div>
    </fieldset>
  );
}
