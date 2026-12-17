import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** Length of the short sound fades that stop clicks at cuts, seconds. */
export const SOFT_FADE_SECS = 0.02;

/**
 * Short fades on both ends of sound clips (clips on audio tracks), so a cut
 * in the middle of a waveform does not click. Ends that already fade, or
 * that crossfade into the clip before, are left alone, and so are clips too
 * short to take them. `ids` limits it to those clips; empty means every clip.
 */
export function softenPlan(view: ProjectView, ids: readonly string[]): { clip: string; fadeIn: number; fadeOut: number }[] {
  const only = new Set(ids);
  const len = secondsToFlicks(SOFT_FADE_SECS);
  const out: { clip: string; fadeIn: number; fadeOut: number }[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "audio" || t.locked) continue;
    for (const c of t.clips) {
      if (only.size && !only.has(c.id)) continue;
      if (c.duration < len * 4) continue;
      const fadeIn = c.fadeIn > 0 || c.dissolve ? c.fadeIn : len;
      const fadeOut = c.fadeOut > 0 ? c.fadeOut : len;
      if (fadeIn !== c.fadeIn || fadeOut !== c.fadeOut) out.push({ clip: c.id, fadeIn, fadeOut });
    }
  }
  return out;
}

/** Shift+Alt+F: soften the sound cuts of the selected clips, or of every sound clip. */
export function softenCuts(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState();
  const ids = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  const plan = softenPlan(session.view(), ids);
  if (plan.length === 0) {
    useProject.setState({ notice: ids.length ? "No sound clips to soften in the selection (only clips on audio tracks, and their ends that do not fade yet)" : "Every sound cut already fades" });
    return 0;
  }
  try {
    session.setManyFades(plan);
    useProject.setState({ notice: `Softened ${plan.length} sound clip${plan.length === 1 ? "" : "s"}: ${Math.round(SOFT_FADE_SECS * 1000)} ms fades at their cuts stop clicks` });
    return plan.length;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}
