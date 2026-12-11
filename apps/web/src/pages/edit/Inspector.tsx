import { useEffect, useState } from "react";
import { BLEND_MODES, type BlendMode } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";

const BLEND_LABEL: Record<BlendMode, string> = { normal: "Normal", screen: "Screen", multiply: "Multiply", add: "Add" };

export function Inspector() {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  let found: { trackKind: string; clip: NonNullable<typeof view>["tracks"][number]["clips"][number] } | null = null;
  for (const t of view?.tracks ?? []) {
    const c = t.clips.find((x) => x.id === selected);
    if (c) found = { trackKind: t.kind, clip: c };
  }
  const clip = found?.clip ?? null;
  const [opacity, setOpacity] = useState(100);
  useEffect(() => setOpacity(Math.round((clip?.opacity ?? 1000) / 10)), [clip?.id, clip?.opacity]);

  if (!clip || !found) return <p className="pool__empty">Select a clip to see its settings.</p>;
  const name = view?.media.find((m) => m.id === clip.media)?.name ?? "Clip";
  const session = () => useProject.getState().session;
  const commitOpacity = () => {
    if (Math.round(clip.opacity / 10) !== opacity) session()?.setClipOpacity(clip.id, opacity * 10);
  };

  return (
    <div className="inspector">
      <p className="inspector__name">{name}</p>
      {found.trackKind === "video" ? (
        <>
          <label className="inspector__row">
            <span>Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              onPointerUp={commitOpacity}
              onKeyUp={commitOpacity}
              onBlur={commitOpacity}
            />
            <output className="timecode">{opacity}%</output>
          </label>
          <label className="inspector__row">
            <span>Blend</span>
            <select value={clip.blend} onChange={(e) => session()?.setClipBlend(clip.id, e.target.value as BlendMode)}>
              {BLEND_MODES.map((m) => (
                <option key={m} value={m}>
                  {BLEND_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <p className="pool__empty">Audio settings come with the mixer.</p>
      )}
    </div>
  );
}
