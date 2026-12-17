import { flicksToSeconds, secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";

export type FadeSide = "in" | "out";

export type FadeChange = { clip: string; fadeIn: number; fadeOut: number };

/**
 * Fades that make the clips under `at` (flicks) fade in from their start up
 * to `at`, or fade out from `at` to their end. Selected clips under `at`
 * win; otherwise every clip under it on an unlocked track. The other fade
 * is kept, shortened if it would overlap. Empty when no clip is under `at`.
 */
export function fadePlan(view: ProjectView, selected: readonly string[], at: number, side: FadeSide): FadeChange[] {
  const under = view.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.filter((c) => c.start < at && at < c.start + c.duration));
  const pick = new Set(selected);
  const chosen = under.some((c) => pick.has(c.id)) ? under.filter((c) => pick.has(c.id)) : under;
  return chosen.map((c) => {
    const into = at - c.start;
    const left = c.start + c.duration - at;
    const fadeIn = side === "in" ? into : Math.min(c.fadeIn ?? 0, into);
    const fadeOut = side === "out" ? left : Math.min(c.fadeOut ?? 0, left);
    return { clip: c.id, fadeIn, fadeOut };
  });
}

/** Alt+I / Alt+O: fade the clips under the playhead in up to it, or out from it. */
export function fadeToPlayhead(side: FadeSide): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState();
  const at = secondsToFlicks(usePlayback.getState().t);
  const plan = fadePlan(session.view(), sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [], at, side);
  if (!plan.length) {
    useProject.setState({ notice: "Put the playhead inside a clip to fade it there" });
    return 0;
  }
  session.setManyFades(plan);
  if (plan.length > 1) {
    useProject.setState({ notice: side === "in" ? `Faded ${plan.length} clips in up to the playhead` : `Faded ${plan.length} clips out from the playhead` });
  } else {
    const len = flicksToSeconds(side === "in" ? plan[0]!.fadeIn : plan[0]!.fadeOut).toFixed(1);
    useProject.setState({ notice: side === "in" ? `Faded the clip in over ${len} s` : `Faded the clip out over the last ${len} s` });
  }
  return plan.length;
}
