import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { hasOwnSound } from "../player/sound";
import { enableTargets } from "./clip-enable";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Mute a clip's sound (Alt+M) and bring it back: the picture plays on, and
 * the clip keeps its volume, fades and keys for when it is unmuted.
 */

/** The clips among `ids` that have sound of their own to mute. */
export function mutable(view: ProjectView, ids: readonly string[]): ClipView[] {
  const pick = new Set(ids);
  const sound = hasOwnSound(view);
  return view.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.filter((c) => pick.has(c.id) && sound(c)));
}

/** Mute the clips, unless every one is already muted, then unmute them. Says what happened. */
export function toggleClipsMuted(clipId?: string): number {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return 0;
  const ids = enableTargets(useSelection.getState().clips, clipId);
  const clips = mutable(view, ids);
  if (!clips.length) {
    useProject.setState({ notice: ids.length ? "None of these clips has sound to mute" : "Select clips to mute or unmute" });
    return 0;
  }
  const muted = clips.every((c) => c.muted);
  try {
    const n = session.setClipsMuted(
      clips.map((c) => c.id),
      !muted,
    );
    const s = n === 1 ? "" : "s";
    if (n) useProject.setState({ notice: muted ? `Unmuted ${n} clip${s}` : `Muted ${n} clip${s}: the picture still plays` });
    return n;
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
}
