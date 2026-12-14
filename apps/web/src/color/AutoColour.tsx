import { useState } from "react";
import { NEUTRAL_GRADE, flicksToSeconds, type ClipView, type Grade } from "@framewright/engine-wasm";
import { gradeLinear } from "../player/compositor";
import { useUiTime } from "../player/live-time";
import { useProject, useProjectView } from "../state/project";
import { MATCH_KEYS, autoKeys, autoTarget, fitGrade, statsOf } from "./auto-grade";
import { clipPixels } from "./frame-sample";

/**
 * One-click Auto (exposure, contrast and white balance from the frame under
 * the playhead) and Match (this shot to another clip's graded look).
 */
export function AutoColour({ clip, base, onGrade, others }: { clip: ClipView; base: Grade; onGrade: (g: Grade) => void; others: { clip: ClipView; label: string }[] }) {
  const view = useProjectView();
  const t = useUiTime();
  const [busy, setBusy] = useState(false);
  if (clip.adjustment) return null;
  const run = async (target: "auto" | ClipView) => {
    if (!view || busy) return;
    setBusy(true);
    try {
      const px = await clipPixels(view, clip, t);
      if (!px?.length) throw new Error("this frame could not be read");
      const stats = statsOf(px);
      let goal = autoTarget(stats);
      if (target !== "auto") {
        const mid = flicksToSeconds(target.start) + flicksToSeconds(target.duration) / 2;
        const ref = await clipPixels(view, target, mid);
        if (!ref?.length) throw new Error("the other clip's frame could not be read");
        const look = target.grade ?? NEUTRAL_GRADE;
        goal = statsOf(ref.map((c) => gradeLinear(c, look)));
      }
      onGrade(fitGrade(px, goal, base, target === "auto" ? autoKeys(stats) : MATCH_KEYS));
      useProject.setState({ notice: target === "auto" ? "Auto colour applied (Undo to go back)" : "Matched to the other clip (Undo to go back)" });
    } catch (e) {
      useProject.setState({ notice: `Could not set the colour: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn" disabled={busy} title="Balance exposure, contrast and white balance from the frame under the playhead" onClick={() => void run("auto")}>
        {busy ? "Working…" : "Auto"}
      </button>
      {others.length ? (
        <select
          aria-label="Match colour to"
          value=""
          disabled={busy}
          title="Match this shot's exposure, contrast, colour and saturation to another clip's graded look"
          onChange={(e) => {
            const ref = others.find((o) => o.clip.id === e.target.value)?.clip;
            if (ref) void run(ref);
          }}
        >
          <option value="">Match to…</option>
          {others.map((o) => (
            <option key={o.clip.id} value={o.clip.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}
    </>
  );
}
