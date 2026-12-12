import { FLICKS_PER_SECOND, type ClipView, type ImportClip, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";

/**
 * Multicam editing (8.15): clips of the same moment from several cameras,
 * lined up on stacked tracks (Sync by sound does that), are the angles.
 * Pressing 1-9 or clicking an angle while playing records a cut to it at
 * the playhead; "Make the cut" lays the result on a new top video track,
 * picture only, so the sound still comes from the angles below.
 */

/** Most angles shown and switchable, one per number key. */
export const ANGLES_MAX = 9;

export interface Angle {
  clip: ClipView;
  name: string;
}

/** A switch to angle `angle` (0-based) at timeline second `at`. */
export interface Cut {
  at: number;
  angle: number;
}

/** The selected clips that can be angles: picture clips at forward speed, bottom track first. */
export function anglesOf(view: ProjectView, ids: readonly string[]): Angle[] {
  const pick = new Set(ids);
  const names = new Map(view.media.map((m) => [m.id, m]));
  const out: Angle[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      const m = names.get(c.media);
      if (!pick.has(c.id) || !m?.hasVideo || m.still || c.title || c.adjustment || c.freeze || c.reversed) continue;
      out.push({ clip: c, name: m.name });
    }
  }
  return out.slice(0, ANGLES_MAX);
}

/** Timeline seconds the angles cover together: earliest start to latest end. */
export function spanOf(angles: readonly Angle[]): [number, number] {
  if (!angles.length) return [0, 0];
  const s = Math.min(...angles.map((a) => a.clip.start));
  const e = Math.max(...angles.map((a) => a.clip.start + a.clip.duration));
  return [s / FLICKS_PER_SECOND, e / FLICKS_PER_SECOND];
}

/** Add a cut, replacing any within half a frame of it; kept in time order. */
export function withCut(cuts: readonly Cut[], cut: Cut, frameSecs: number): Cut[] {
  return [...cuts.filter((c) => Math.abs(c.at - cut.at) >= frameSecs / 2), cut].sort((a, b) => a.at - b.at);
}

/** The angle in effect at `t`: the last cut at or before it, else the first angle. */
export function angleAt(cuts: readonly Cut[], t: number): number {
  let k = 0;
  for (const c of cuts) if (c.at <= t + 1e-9) k = c.angle;
  return k;
}

/**
 * The program track's clips: over the angles' span, each stretch between
 * cuts shows its angle, from the matching moment of that angle's clip.
 * Stretches an angle does not cover are left empty; cut times snap to
 * whole frames (`frame` flicks) and repeated angles join up.
 */
export function programClips(angles: readonly Angle[], cuts: readonly Cut[], frame: number): ImportClip[] {
  if (!angles.length) return [];
  const [s, e] = spanOf(angles);
  const snap = (secs: number) => Math.round((secs * FLICKS_PER_SECOND) / frame) * frame;
  const bounds: { from: number; angle: number }[] = [{ from: snap(s), angle: angleAt(cuts, s) }];
  for (const c of cuts) {
    const at = snap(c.at);
    if (at <= bounds[0]!.from || at >= snap(e)) continue;
    const last = bounds[bounds.length - 1]!;
    if (at === last.from) last.angle = c.angle;
    else if (c.angle !== last.angle) bounds.push({ from: at, angle: c.angle });
  }
  const end = snap(e);
  const out: ImportClip[] = [];
  bounds.forEach((b, i) => {
    const to = bounds[i + 1]?.from ?? end;
    const a = angles[b.angle];
    if (!a) return;
    const from = Math.max(b.from, a.clip.start);
    const until = Math.min(to, a.clip.start + a.clip.duration);
    if (until <= from) return;
    const speed = a.clip.speed ?? 1000;
    out.push({
      media: a.clip.media,
      start: from,
      sourceIn: a.clip.sourceIn + Math.round(((from - a.clip.start) * speed) / 1000),
      duration: until - from,
      ...(speed !== 1000 ? { speed } : {}),
      silent: true,
    });
  });
  return out;
}

export const useMulticam = create<{ open: boolean; angles: string[]; cuts: Cut[] }>(() => ({ open: false, angles: [], cuts: [] }));
