import { useState } from "react";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";

const PX_PER_SEC = 24;

/**
 * A plain DOM timeline so edits can be seen and checked now. The engine's
 * GPU timeline replaces it in P3; the data and edit calls stay the same.
 */
export function Timeline() {
  const view = useProjectView();
  const [selected, setSelected] = useState<string | null>(null);
  if (!view) return <p className="pool__empty">Loading the engine…</p>;
  if (view.tracks.length === 0) return <p className="pool__empty">Double-click a clip in Media to add it here.</p>;
  const names = new Map(view.media.map((m) => [m.id, m.name]));

  function remove(ripple: boolean) {
    const s = useProject.getState().session;
    if (!s || !selected) return;
    if (ripple) s.rippleDelete(selected);
    else s.deleteClip(selected);
    setSelected(null);
  }

  return (
    <div
      className="tl"
      tabIndex={0}
      aria-label="Timeline"
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          remove(e.shiftKey);
        }
      }}
    >
      {view.tracks.map((t) => (
        <div key={t.id} className={`tl__track tl__track--${t.kind}`}>
          <span className="tl__label">{t.name}</span>
          <div className="tl__lane">
            {t.clips.map((c) => (
              <button
                key={c.id}
                type="button"
                className="tl__clip"
                aria-pressed={selected === c.id}
                style={{
                  left: flicksToSeconds(c.start) * PX_PER_SEC,
                  width: Math.max(4, flicksToSeconds(c.duration) * PX_PER_SEC),
                }}
                onPointerDown={() => setSelected(c.id)}
              >
                {names.get(c.media) ?? "clip"}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
