import { create } from "zustand";
import type { ClipView, ProjectView, TrackView } from "@framewright/engine-wasm";
import { useProject } from "./project";

/**
 * Storyboard: the clips of one video track as cards in a grid, in the
 * order they play, to rearrange the story by moving cards instead of
 * dragging on the timeline. Clips are laid back to back from where the
 * first one starts (gaps close up), each keeping its length, trim and
 * look. Titles, stickers and other clips on other tracks that sit wholly
 * over one clip travel with it, so a caption stays on its shot.
 */

export const useStoryboard = create<{ open: boolean; track: string | null; set: (open: boolean, track?: string | null) => void }>((set) => ({
  open: false,
  track: null,
  set: (open, track = null) => set({ open, track }),
}));

/** Video tracks with at least one clip, for the track picker. */
export function storyboardTracks(view: ProjectView): TrackView[] {
  return view.tracks.filter((t) => t.kind === "video" && t.clips.length > 0);
}

/** The track to show: the asked one if it still has clips, else the one with the most clips (the lowest on a tie). */
export function storyboardTrack(view: ProjectView, wanted: string | null): TrackView | null {
  const tracks = storyboardTracks(view);
  const asked = tracks.find((t) => t.id === wanted);
  if (asked) return asked;
  let best: TrackView | null = null;
  for (const t of tracks) if (!best || t.clips.length > best.clips.length) best = t;
  return best;
}

/** The track's clips in play order. */
export function cards(track: TrackView): ClipView[] {
  return [...track.clips].sort((a, b) => a.start - b.start);
}

/** `ids` with the card at `from` moved to index `to`. */
export function moveCard<T>(ids: readonly T[], from: number, to: number): T[] {
  const out = [...ids];
  if (from < 0 || from >= out.length) return out;
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it!);
  return out;
}

export interface Retime {
  clip: string;
  start: number;
  duration: number;
}

/**
 * New starts for the track's clips in `order` (clip ids), back to back
 * from the first clip's start, plus the riders on other unlocked tracks
 * that sit wholly within one moved clip. Only clips whose start changes
 * are listed. Null when the order is not a reordering of the track's clips.
 */
export function planStoryboard(view: ProjectView, trackId: string, order: readonly string[]): Retime[] | null {
  const track = view.tracks.find((t) => t.id === trackId);
  if (!track) return null;
  const now = cards(track);
  if (order.length !== now.length || new Set(order).size !== order.length || !order.every((id) => now.some((c) => c.id === id))) return null;
  const byId = new Map(now.map((c) => [c.id, c]));
  const shift = new Map<string, number>();
  let at = now[0]?.start ?? 0;
  const out: Retime[] = [];
  for (const id of order) {
    const c = byId.get(id)!;
    shift.set(id, at - c.start);
    if (at !== c.start) out.push({ clip: id, start: at, duration: c.duration });
    at += c.duration;
  }
  for (const t of view.tracks) {
    if (t.id === trackId || t.locked) continue;
    for (const r of t.clips) {
      const hosts = now.filter((c) => r.start >= c.start && r.start + r.duration <= c.start + c.duration);
      if (hosts.length !== 1) continue;
      const d = shift.get(hosts[0]!.id)!;
      if (d !== 0) out.push({ clip: r.id, start: r.start + d, duration: r.duration });
    }
  }
  return out;
}

/** Put the track's clips in `order`, as one undo step. False (with a notice) when it cannot. */
export function applyStoryboard(trackId: string, order: readonly string[]): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const plan = planStoryboard(session.view(), trackId, order);
  if (!plan) return false;
  if (plan.length === 0) return true;
  try {
    session.retimeClips(plan, "Reorder clips");
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    useProject.setState({ notice: `Could not reorder: ${/locked/i.test(msg) ? "the track is locked" : /overlap/i.test(msg) ? "a clip on another track would land on top of another one" : msg}` });
    return false;
  }
}
