import { FLICKS_PER_SECOND, flicksToSeconds, secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { player, usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** A cut between two touching clips: `left` ends where the next clip starts, at `at` (flicks). */
export type Cut = { left: string; at: number };

/**
 * The cut to roll: an edge of the selected clip with a clip touching it,
 * the one nearer the playhead; otherwise the cut on an unlocked track
 * nearest the playhead within a second (top video track first on a tie).
 */
export function cutToRoll(view: ProjectView, selected: string | null, at: number, within = secondsToFlicks(1)): Cut | null {
  const tracks = [...view.tracks.filter((t) => t.kind === "video").reverse(), ...view.tracks.filter((t) => t.kind !== "video")].filter((t) => !t.locked);
  const cuts: (Cut & { picked: boolean })[] = [];
  for (const t of tracks) {
    const clips = [...t.clips].sort((a, b) => a.start - b.start);
    clips.forEach((c, i) => {
      const next = clips[i + 1];
      if (next && c.start + c.duration === next.start) cuts.push({ left: c.id, at: next.start, picked: c.id === selected || next.id === selected });
    });
  }
  const pool = selected && cuts.some((c) => c.picked) ? cuts.filter((c) => c.picked) : cuts.filter((c) => Math.abs(c.at - at) <= within);
  let best: (typeof pool)[number] | null = null;
  for (const c of pool) if (!best || Math.abs(c.at - at) < Math.abs(best.at - at)) best = c;
  return best ? { left: best.left, at: best.at } : null;
}

/** Ctrl+← / Ctrl+→: roll the cut near the playhead a frame (Shift: ten), and keep the playhead on it. */
export function rollCut(frames: number): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const cut = cutToRoll(view, useSelection.getState().clip, secondsToFlicks(usePlayback.getState().t));
  if (!cut) {
    useProject.setState({ notice: "No cut between two clips near the playhead to roll" });
    return false;
  }
  const delta = Math.round((frames * FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum);
  try {
    session.rollEdit(cut.left, delta);
  } catch {
    useProject.setState({ notice: "The cut can't move further that way: a clip would run out of media or vanish" });
    return false;
  }
  void player()?.seek(flicksToSeconds(cut.at + delta));
  const n = Math.abs(frames);
  useProject.setState({ notice: `Rolled the cut ${n} frame${n === 1 ? "" : "s"} ${frames < 0 ? "earlier" : "later"}` });
  return true;
}
