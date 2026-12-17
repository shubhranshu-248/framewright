import { useState } from "react";
import { Wand2 } from "lucide-react";
import { NEUTRAL_GRADE, flicksToSeconds, type ClipView, type Grade, type ProjectView } from "@framewright/engine-wasm";
import { gradeLinear } from "../player/compositor";
import { useUiTime } from "../player/live-time";
import { useProject, useProjectView } from "../state/project";
import { MATCH_KEYS, autoKeys, autoTarget, fitGrade, statsOf } from "./auto-grade";
import { clipPixels } from "./frame-sample";

/** The middle of a clip on the timeline, seconds. */
function middleOf(c: ClipView): number {
  return flicksToSeconds(c.start) + flicksToSeconds(c.duration) / 2;
}

/** The look a clip's frame at `t` should reach: its own Auto target, or a reference clip's graded frame. */
async function gradeFor(view: ProjectView, clip: ClipView, t: number, base: Grade, ref: { clip: ClipView; t: number; grade: Grade } | null): Promise<Grade> {
  const px = await clipPixels(view, clip, t);
  if (!px?.length) throw new Error("this frame could not be read");
  const stats = statsOf(px);
  if (!ref) return fitGrade(px, autoTarget(stats), base, autoKeys(stats));
  const rp = await clipPixels(view, ref.clip, ref.t);
  if (!rp?.length) throw new Error("the other clip's frame could not be read");
  return fitGrade(px, statsOf(rp.map((c) => gradeLinear(c, ref.grade))), base, MATCH_KEYS);
}

/**
 * Auto or Match on many clips (each at its middle frame), as one undo step.
 * Clips whose frame cannot be read are left as they are.
 */
async function gradeAll(view: ProjectView, clips: readonly ClipView[], ref: { clip: ClipView; t: number; grade: Grade } | null): Promise<number> {
  const out: [string, Grade][] = [];
  for (const [i, c] of clips.entries()) {
    useProject.setState({ notice: `${ref ? "Matching" : "Balancing"} clip ${i + 1} of ${clips.length}…` });
    try {
      out.push([c.id, await gradeFor(view, c, middleOf(c), c.grade ?? NEUTRAL_GRADE, ref)]);
    } catch {
      // Unreadable (missing media): leave it alone.
    }
  }
  if (out.length) useProject.getState().session?.setClipGrades(out, ref ? "Match every clip" : "Auto colour every clip");
  return out.length;
}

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
      const ref = target === "auto" ? null : { clip: target, t: middleOf(target), grade: target.grade ?? NEUTRAL_GRADE };
      onGrade(await gradeFor(view, clip, t, base, ref));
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
        <Wand2 size={14} aria-hidden="true" />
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
      {others.length ? (
        <select
          aria-label="Colour every clip"
          value=""
          disabled={busy}
          title="Balance or match every clip on the timeline in one step (Undo takes it all back)"
          onChange={(e) => {
            const how = e.target.value;
            if (!view || busy || !how) return;
            const all = [clip, ...others.map((o) => o.clip)].filter((c) => !c.adjustment);
            const ref = how === "match" ? { clip, t, grade: base } : null;
            setBusy(true);
            void gradeAll(view, how === "match" ? all.filter((c) => c.id !== clip.id) : all, ref)
              .then((n) => useProject.setState({ notice: n ? `${how === "match" ? "Matched" : "Balanced"} ${n} clip${n === 1 ? "" : "s"} (Undo to go back)` : "No clip could be read" }))
              .catch((err) => useProject.setState({ notice: `Could not set the colour: ${err instanceof Error ? err.message : String(err)}` }))
              .finally(() => setBusy(false));
          }}
        >
          <option value="">Every clip…</option>
          <option value="auto">Auto colour every clip</option>
          <option value="match">Match every clip to this one</option>
        </select>
      ) : null}
    </>
  );
}
