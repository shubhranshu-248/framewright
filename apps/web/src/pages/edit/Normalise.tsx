import { useState } from "react";
import { NORMALISE_TARGETS, normaliseSelected, useNormalise } from "../../state/normalise";
import "../../styles/normalise.css";

const KEY = "fw.normaliseTarget";

/** Bring the selected clips to one loudness: measured, then each clip's volume set. */
export function NormaliseRow() {
  const busy = useNormalise((s) => s.busy);
  const [target, setTarget] = useState<number>(() => Number(localStorage.getItem(KEY)) || -16);
  return (
    <div className="inspector__row">
      <span>Loudness</span>
      <span className="inspector__inline">
        <select
          aria-label="Loudness target"
          value={target}
          onChange={(e) => {
            const v = Number(e.target.value);
            setTarget(v);
            localStorage.setItem(KEY, String(v));
          }}
        >
          {NORMALISE_TARGETS.map((t) => (
            <option key={t.lufs} value={t.lufs}>
              {t.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn--small"
          disabled={busy}
          title="Measure the selected clips and set each one's volume so they all play at this loudness, peaks kept under -1 dBFS (one undo step)"
          onClick={() => void normaliseSelected(target)}
        >
          {busy ? "Measuring…" : "Normalise"}
        </button>
        <button
          type="button"
          className="btn btn--small"
          title="Short fades at both ends of the selected sound clips (on audio tracks) so their cuts do not click (Shift+Alt+F; one undo step)"
          onClick={() => void import("../../state/soften-cuts").then((m) => m.softenCuts())}
        >
          Soften cuts
        </button>
      </span>
    </div>
  );
}
