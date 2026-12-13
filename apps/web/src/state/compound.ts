import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { player, usePlayback } from "../player/playback-store";
import { sequenceOfClip } from "../player/compound";

/** "Compound clip 3": the next free name. */
export function nextCompoundName(view: Pick<ProjectView, "sequences">): string {
  const used = new Set((view.sequences ?? []).map((s) => s.name));
  let n = (view.sequences?.length ?? 0) + 1;
  while (used.has(`Compound clip ${n}`)) n++;
  return `Compound clip ${n}`;
}

/**
 * Where the playhead was when each open compound was entered, and how
 * timeline time maps into it (inner = outer - offset), outermost first.
 */
const entered: { outerT: number; offset: number }[] = [];

function notice(text: string): void {
  useProject.setState({ notice: text });
}

/** Alt+G: fold the selected clips into one compound clip. Returns its id. */
export function makeCompoundFromSelection(): string | null {
  const session = useProject.getState().session;
  if (!session) return null;
  const { clips } = useSelection.getState();
  if (clips.length === 0) {
    notice("Select the clips to fold into a compound clip first");
    return null;
  }
  try {
    const id = session.makeCompound(clips, nextCompoundName(session.view()));
    useSelection.getState().select(id);
    notice(`Made a compound clip of ${clips.length} clip${clips.length > 1 ? "s" : ""}. Double-click it to edit inside.`);
    return id;
  } catch (e) {
    notice(e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Shift+Alt+G: put the selected compound clip's clips back on the timeline. */
export function breakSelectedCompound(): number {
  const session = useProject.getState().session;
  const clip = useSelection.getState().clip;
  if (!session || !clip) return 0;
  const view = session.view();
  const c = view.tracks.flatMap((t) => t.clips).find((x) => x.id === clip);
  if (!c || !sequenceOfClip(view, c)) {
    notice("Select a compound clip to break apart");
    return 0;
  }
  try {
    const back = session.breakCompound(clip);
    useSelection.getState().selectMany(back);
    notice(`Broke the compound clip apart into ${back.length} clip${back.length === 1 ? "" : "s"}`);
    return back.length;
  } catch (e) {
    notice(e instanceof Error ? e.message : String(e));
    return 0;
  }
}

/** Double-click: edit inside a compound clip, with the playhead at the same frame. */
export function openCompound(clipId: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const c = view.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  const seq = c ? sequenceOfClip(view, c) : undefined;
  if (!c || !seq) return false;
  const t = usePlayback.getState().t;
  const offset = flicksToSeconds(c.start - c.sourceIn);
  entered.push({ outerT: t, offset });
  session.openSequence(seq.id);
  useSelection.getState().select(null);
  const inner = Math.min(Math.max(t, flicksToSeconds(c.start)), flicksToSeconds(c.start + c.duration)) - offset;
  void player()?.seek(Math.max(0, inner));
  return true;
}

/** Back out to `depth` compounds deep (0 = the main timeline). */
export function closeCompound(depth?: number): void {
  const session = useProject.getState().session;
  const view = session?.view();
  const open = view?.focus?.path.length ?? 0;
  if (!session || !view || open === 0) return;
  // A timeline of its own is not closed this way, only the compounds inside it.
  const base = timelineDepth(view);
  if (open <= base) return;
  const to = Math.max(base, Math.min(open - 1, depth ?? open - 1));
  // The playhead keeps its frame where that frame is in the outer timeline.
  let t = usePlayback.getState().t;
  while (entered.length > to) t += entered.pop()!.offset;
  session.closeSequence(to);
  entered.length = Math.min(entered.length, session.view().focus?.path.length ?? 0);
  useSelection.getState().select(null);
  void player()?.seek(Math.max(0, t));
}

/** 1 when the editor shows one of the extra timelines (its compounds open inside it), else 0. */
export function timelineDepth(view: Pick<ProjectView, "focus" | "sequences">): number {
  const first = view.focus?.path[0]?.id;
  return first && view.sequences?.some((s) => s.id === first && s.timeline) ? 1 : 0;
}

/** Switching timelines: forget where compounds were entered (the timeline itself starts at 0). */
export function resetEntered(timeline: boolean): void {
  entered.length = 0;
  if (timeline) entered.push({ outerT: 0, offset: 0 });
}
