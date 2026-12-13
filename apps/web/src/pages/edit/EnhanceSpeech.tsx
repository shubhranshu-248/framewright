import { useState } from "react";
import type { ClipView } from "@framewright/engine-wasm";
import { STRENGTHS, enhanceSpeech, useEnhance } from "../../state/enhance-speech";
import "../../styles/enhance.css";

const KEY = "fw.enhanceStrength";

/** Clean up the voice in a clip with a small on-device model; the result is a new sound file the clip plays. */
export function EnhanceSpeechRow({ clip }: { clip: ClipView }) {
  const stage = useEnhance((s) => s.stage);
  const [strength, setStrength] = useState<number>(() => Number(localStorage.getItem(KEY)) || 1);
  const mine = stage.kind !== "idle" && stage.clip === clip.id;
  const busy = stage.kind === "working";
  return (
    <div className="inspector__row inspector__row--wrap">
      <span>Speech</span>
      <span className="inspector__inline">
        <select
          className="enhance__strength"
          aria-label="Enhance strength"
          value={strength}
          disabled={busy}
          onChange={(e) => {
            const v = Number(e.target.value);
            setStrength(v);
            localStorage.setItem(KEY, String(v));
          }}
        >
          {STRENGTHS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn--small"
          disabled={busy}
          title="Remove background noise, hum and room echo from the voice, on this device. The cleaned sound is saved as a new file the clip plays; the original file is not changed (Undo swaps it back)."
          onClick={() => void enhanceSpeech(clip.id, strength)}
        >
          {mine && stage.kind === "working" ? `Enhancing… ${Math.round(stage.progress * 100)}%` : "Enhance speech"}
        </button>
      </span>
      {mine && stage.kind === "error" ? (
        <p className="enhance__error" role="alert">
          {stage.message}
        </p>
      ) : null}
    </div>
  );
}
