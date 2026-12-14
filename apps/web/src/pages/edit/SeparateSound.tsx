import type { ClipView } from "@framewright/engine-wasm";
import { formatBytes, STEMS_MODEL } from "../../ai/models";
import "../../styles/enhance.css";
import { cancelSeparate, separateSound, useSeparate } from "../../state/separate";

/** Keep only the voice, or only the music, of a clip's sound (worked out on this device). */
export function SeparateSoundRow({ clip }: { clip: ClipView }) {
  const stage = useSeparate((s) => s.stage);
  const mine = stage.kind !== "idle" && stage.clip === clip.id;
  const busy = stage.kind === "working";
  const tip = `HT-Demucs (${STEMS_MODEL.licence}), downloaded once on first use (${formatBytes(STEMS_MODEL.bytes)}). The result is saved as a new file the clip plays; the original is not changed (Undo swaps it back).`;
  return (
    <div className="inspector__row inspector__row--wrap">
      <span title="Keep only the voice, or only the music">Keep</span>
      <span className="inspector__inline">
        {mine && stage.kind === "working" ? (
          <>
            <span className="enhance__progress" role="status">
              {stage.note}… {Math.round(stage.progress * 100)}%
            </span>
            <button type="button" className="btn btn--small" onClick={() => cancelSeparate(clip.id)}>
              Stop
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn--small" disabled={busy} title={`Remove the music and background, keep the voice. ${tip}`} onClick={() => void separateSound(clip.id, "voice")}>
              Voice only
            </button>
            <button type="button" className="btn btn--small" disabled={busy} title={`Remove the voice, keep the music. ${tip}`} onClick={() => void separateSound(clip.id, "music")}>
              Music only
            </button>
          </>
        )}
      </span>
      {mine && stage.kind === "error" ? (
        <p className="enhance__error" role="alert">
          {stage.message}
        </p>
      ) : null}
    </div>
  );
}
