import { useSyncExternalStore } from "react";
import type { ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { player } from "../player/playback-store";
import { resetEntered, timelineDepth } from "./compound";

/** The extra timelines of a project, in the order they were made. */
export function timelinesOf(view: Pick<ProjectView, "sequences">): { id: string; name: string; media: string }[] {
  return (view.sequences ?? []).filter((s) => s.timeline).map((s) => ({ id: s.id, name: s.name, media: s.media }));
}

/** The timeline the editor shows: an extra timeline's id, or null for the main one. */
export function currentTimeline(view: Pick<ProjectView, "focus" | "sequences">): string | null {
  return timelineDepth(view) ? view.focus!.path[0]!.id : null;
}

/** "Timeline 2": the main timeline is Timeline 1, so new ones count on from there. */
export function nextTimelineName(view: Pick<ProjectView, "sequences">): string {
  const used = new Set((view.sequences ?? []).map((s) => s.name));
  let n = timelinesOf(view).length + 2;
  while (used.has(`Timeline ${n}`)) n++;
  return `Timeline ${n}`;
}

function show(seq: string | null): void {
  const session = useProject.getState().session;
  if (!session) return;
  session.openTimeline(seq);
  resetEntered(seq !== null);
  // Export follows the timeline being edited (Deliver can pick another).
  useDeliverTimeline.setState({ seq });
  useSelection.getState().select(null);
  void player()?.seek(0);
}

/** Make an empty timeline and show it. */
export function newTimeline(): string | null {
  const session = useProject.getState().session;
  if (!session) return null;
  const name = nextTimelineName(session.rootView());
  const seq = session.newTimeline(name);
  show(seq);
  useProject.setState({ notice: `Made ${name}. Drag it from Media into another timeline to use it there.` });
  return seq;
}

export function openTimeline(seq: string | null): void {
  show(seq);
}

/** Delete an extra timeline (Ctrl+Z brings it back) and go to the main one. */
export function deleteTimeline(seq: string): void {
  const session = useProject.getState().session;
  if (!session) return;
  const name = timelinesOf(session.rootView()).find((t) => t.id === seq)?.name ?? "the timeline";
  session.deleteTimeline(seq);
  show(null);
  useProject.setState({ notice: `Deleted ${name} (Ctrl+Z brings it back)` });
}

/** Which timeline Deliver exports: null is the main one. */
export const useDeliverTimeline = create<{ seq: string | null }>(() => ({ seq: null }));

/** The view export uses: the chosen timeline, or the main one when that is gone. */
export function exportView(session: { rootView(): ProjectView; timelineView(seq: string | null): ProjectView }, seq = useDeliverTimeline.getState().seq): ProjectView {
  if (seq && timelinesOf(session.rootView()).some((t) => t.id === seq)) return session.timelineView(seq);
  return session.rootView();
}

const noop = () => () => {};

/** The view Deliver shows and exports (see exportView); re-renders on edits and on picking another timeline. */
export function useExportView(): ProjectView | null {
  const session = useProject((s) => s.session);
  useDeliverTimeline((s) => s.seq);
  return useSyncExternalStore(
    session ? (cb) => session.subscribe(cb) : noop,
    () => (session ? exportView(session) : null),
  );
}
