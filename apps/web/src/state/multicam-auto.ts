import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import type { Angle, Cut } from "./multicam";

/**
 * Follow the speaker: with a microphone on each camera (or each person's
 * own mic on their angle), cut to whichever angle is clearly loudest. A
 * new shot has to be held for a moment before the cut, and every shot
 * lasts at least `minShot`, so a cough or a quick "yes" does not flash a
 * cut. When nobody is clearly ahead (both talking, or quiet) the cut goes
 * to the wide angle if there is one, else stays where it is.
 */

/** Window for loudness, seconds. */
export const FOLLOW_WIN = 0.1;

export interface FollowOptions {
  /** Shortest shot, seconds. */
  minShot?: number;
  /** How long a new speaker must lead before the cut, seconds. */
  hold?: number;
  /** How much louder (dB) the speaker must be than every other angle. */
  lead?: number;
  /** Below this (dBFS) an angle counts as quiet. */
  floor?: number;
  /** Angle to show when nobody leads; left out to stay on the last speaker. */
  wide?: number;
}

/** Loudness (dBFS) of each FOLLOW_WIN window, a little smoothed so single syllables do not count. */
export function followLevels(mono: Float32Array, rate: number): Float32Array {
  const n = Math.max(1, Math.round(FOLLOW_WIN * rate));
  const power = new Float32Array(Math.floor(mono.length / n));
  for (let w = 0; w < power.length; w++) {
    let sum = 0;
    for (let i = w * n; i < (w + 1) * n; i++) sum += mono[i]! * mono[i]!;
    power[w] = sum / n;
  }
  // Average the power over 0.5 s around each window.
  const out = new Float32Array(power.length);
  const r = 2;
  for (let w = 0; w < power.length; w++) {
    let s = 0;
    let k = 0;
    for (let j = Math.max(0, w - r); j <= Math.min(power.length - 1, w + r); j++, k++) s += power[j]!;
    out[w] = 10 * Math.log10(s / k + 1e-12);
  }
  return out;
}

/** Cuts (seconds from `start`) following the loudest angle; `levels[a][w]` is angle a's level in window w. */
export function speakerCuts(levels: readonly Float32Array[], start: number, o: FollowOptions = {}): Cut[] {
  const { minShot = 2, hold = 0.6, lead = 6, floor = -45, wide } = o;
  const windows = Math.max(0, ...levels.map((l) => l.length));
  const level = (a: number, w: number) => levels[a]?.[w] ?? -120;
  const leader = (w: number): number | null => {
    let best = -1;
    for (let a = 0; a < levels.length; a++) if (best < 0 || level(a, w) > level(best, w)) best = a;
    if (best < 0 || level(best, w) < floor) return null;
    for (let a = 0; a < levels.length; a++) if (a !== best && level(best, w) - level(a, w) < lead) return null;
    return best;
  };
  const want = (w: number, current: number) => leader(w) ?? wide ?? current;
  const holdW = Math.max(1, Math.round(hold / FOLLOW_WIN));
  const minW = Math.max(1, Math.round(minShot / FOLLOW_WIN));
  let current = 0;
  // Open on whoever speaks first.
  for (let w = 0; w < windows; w++) {
    const l = leader(w);
    if (l !== null) {
      current = l;
      break;
    }
  }
  const cuts: Cut[] = [{ at: start, angle: current }];
  let shotFrom = 0;
  let runAngle = current;
  let runFrom = 0;
  for (let w = 0; w < windows; w++) {
    const a = want(w, current);
    if (a !== runAngle) {
      runAngle = a;
      runFrom = w;
    }
    if (runAngle !== current && w - runFrom + 1 >= holdW) {
      // Cut where the new speaker began, unless that would cut the last shot short.
      const at = Math.max(runFrom, shotFrom + minW);
      if (at <= w) {
        current = runAngle;
        shotFrom = at;
        cuts.push({ at: start + at * FOLLOW_WIN, angle: current });
      }
    }
  }
  return cuts;
}

/** Each angle's level over the angles' span [s, e] (timeline seconds), quiet where the angle has no picture. */
export async function angleLevels(angles: readonly Angle[], s: number, e: number, mediaOf: (id: string) => { fingerprint: string; hasAudio: boolean } | undefined, read: (fingerprint: string, from: number, to: number) => Promise<{ mono: Float32Array; rate: number }>): Promise<Float32Array[]> {
  const windows = Math.ceil((e - s) / FOLLOW_WIN);
  const out: Float32Array[] = [];
  for (const a of angles) {
    const lv = new Float32Array(windows).fill(-120);
    const m = mediaOf(a.clip.media);
    if (m?.hasAudio && (a.clip.speed ?? 1000) === 1000) {
      const start = a.clip.start / FLICKS_PER_SECOND;
      const from = a.clip.sourceIn / FLICKS_PER_SECOND;
      const dur = a.clip.duration / FLICKS_PER_SECOND;
      const { mono, rate } = await read(m.fingerprint, from, from + dur);
      const own = followLevels(mono, rate);
      const offset = Math.round((start - s) / FOLLOW_WIN);
      for (let w = 0; w < own.length; w++) if (w + offset >= 0 && w + offset < windows) lv[w + offset] = own[w]!;
    }
    out.push(lv);
  }
  return out;
}
