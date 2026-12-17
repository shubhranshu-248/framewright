import { create } from "zustand";
import { secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** Which clip the duration dialog (Ctrl+R) is changing; null when it is closed. */
export const useClipDuration = create<{ clip: string | null; open: (clip: string) => void; close: () => void }>((set, get) => ({
  clip: null,
  open: (clip) => set({ clip }),
  close: () => {
    if (get().clip !== null) set({ clip: null });
  },
}));

/** Speeds the engine accepts, in thousandths (0.1× to 10×). */
export const SPEED_MIN = 100;
export const SPEED_MAX = 10_000;

/** How a new length is reached: play the same footage faster or slower, or use more or less of it. */
export type DurationMode = "speed" | "trim";

/** Whether the clip's length can change by speed: moving pictures or sound from a file. */
export function canRetime(view: Pick<ProjectView, "media">, c: ClipView): boolean {
  if (c.title || c.freeze || c.adjustment) return false;
  const m = view.media.find((x) => x.id === c.media);
  return !!m && !m.still && !m.fingerprint.startsWith("seq:") && (m.hasVideo || m.hasAudio);
}

/** The speed (thousandths) that plays the clip's footage in `duration` flicks, or null outside 0.1×..10×. */
export function speedFor(c: Pick<ClipView, "duration" | "speed">, duration: number): number | null {
  if (!(duration > 0)) return null;
  const speed = Math.round(((c.speed ?? 1000) * c.duration) / duration);
  return speed >= SPEED_MIN && speed <= SPEED_MAX ? speed : null;
}

/** "2×", "0.5×", "1.25×". */
export function speedText(speed: number): string {
  return `${Math.round(speed) / 1000}×`;
}

/** The clip the dialog should open on: the selected one (the last picked when several are). */
export function openDurationForSelection(): boolean {
  const session = useProject.getState().session;
  const id = useSelection.getState().clip;
  if (!session || !id || !session.view().tracks.some((t) => t.clips.some((c) => c.id === id))) {
    useProject.setState({ notice: "Select a clip, then press Ctrl+R to change its duration" });
    return false;
  }
  useClipDuration.getState().open(id);
  return true;
}

/**
 * Give clip `id` a new length of `secs`. By speed, later clips on the track
 * move along (the engine's speed change ripples). By trim, the end moves:
 * with `ripple` the clips after it follow, without it they stay put and the
 * clip must have room. Returns the notice, or throws the engine's reason.
 */
export function applyDuration(id: string, secs: number, mode: DurationMode, ripple: boolean): string {
  const session = useProject.getState().session;
  if (!session) throw new Error("No project is open");
  const view = session.view();
  const c = view.tracks.flatMap((t) => t.clips).find((x) => x.id === id);
  if (!c) throw new Error("That clip is no longer on the timeline");
  const duration = secondsToFlicks(secs);
  if (duration <= 0) throw new Error("A clip needs some length");
  if (mode === "speed") {
    const speed = speedFor(c, duration);
    if (speed === null) throw new Error("that length needs a speed outside 0.1× to 10×");
    if (speed === (c.speed ?? 1000)) return "The clip already has that length";
    session.setClipSpeed(c.id, speed);
    return `Changed the clip to ${speedText(speed)} speed to fit`;
  }
  const delta = duration - c.duration;
  if (delta === 0) return "The clip already has that length";
  if (ripple) session.rippleTrim(c.id, "tail", delta);
  else session.trimClip(c.id, "tail", delta);
  return delta > 0 ? "Lengthened the clip" : "Shortened the clip";
}
