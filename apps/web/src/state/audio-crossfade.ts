import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";

/** Length of a crossfade added with Shift+D. */
export const CROSSFADE_SECS = 1;

/** A cut between two touching clips on an audio track. */
export type AudioCut = { clip: string; track: string; crossfade: number; duration: number };

/**
 * The cut on an unlocked audio track nearest `at` (flicks), within a second:
 * where a clip starts exactly where the one before it ends. Video tracks are
 * left to D, which crossfades their sound along with the picture.
 */
export function audioCutNear(view: ProjectView, at: number, within = secondsToFlicks(1)): AudioCut | null {
  let best: (AudioCut & { dist: number }) | null = null;
  for (const track of view.tracks) {
    if (track.kind !== "audio" || track.locked) continue;
    const clips = [...track.clips].sort((a, b) => a.start - b.start);
    clips.forEach((c, i) => {
      const prev = clips[i - 1];
      if (!prev || prev.start + prev.duration !== c.start) return;
      const dist = Math.abs(c.start - at);
      if (dist <= within && (!best || dist < best.dist)) best = { clip: c.id, track: track.name ?? track.id, crossfade: c.dissolve ?? 0, duration: c.duration, dist };
    });
  }
  if (!best) return null;
  const { dist: _d, ...cut } = best as AudioCut & { dist: number };
  return cut;
}

/**
 * Shift+D: add a one-second crossfade at the audio cut nearest the playhead,
 * or take it away if that cut already has one. The clip before plays on
 * into the next one's fade-in, so music and voice edits stop clicking.
 */
export function toggleAudioCrossfade(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const cut = audioCutNear(session.view(), secondsToFlicks(usePlayback.getState().t));
  if (!cut) {
    useProject.setState({ notice: "No cut between two sound clips near the playhead" });
    return false;
  }
  const length = cut.crossfade > 0 ? 0 : Math.min(secondsToFlicks(CROSSFADE_SECS), cut.duration);
  session.setClipDissolve(cut.clip, length);
  useProject.setState({ notice: length ? `Added a 1 second crossfade on ${cut.track}` : `Removed the crossfade on ${cut.track}` });
  return true;
}
