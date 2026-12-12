import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { monoOf, windowLevels } from "./silences";

/**
 * Highlight finder (8.7): the liveliest stretches of a clip by its sound,
 * such as cheering, laughter, music kicking in or a fast exchange. Each
 * second is scored on how loud it is and how many sharp rises it has
 * (claps, hits, words), both against the clip's own average; the best
 * non-overlapping stretches get markers, so cutting a reel is a matter of
 * jumping between them.
 */

/** Seconds per level window (see windowLevels). */
const WIN = 0.02;
const PER_SEC = Math.round(1 / WIN);
/** Longest stretch of a clip listened to, seconds. */
const MAX_SECS = 1800;

export interface Highlight {
  /** Start, seconds into the listened sound. */
  start: number;
  /** How far above the clip's average, in standard deviations. */
  score: number;
}

function zscores(v: Float64Array): Float64Array {
  let mean = 0;
  for (const x of v) mean += x;
  mean /= Math.max(1, v.length);
  let sd = 0;
  for (const x of v) sd += (x - mean) ** 2;
  sd = Math.sqrt(sd / Math.max(1, v.length)) || 1;
  return v.map((x) => (x - mean) / sd);
}

/** Per second: loudness (90th percentile of the windows, dB) and sharp rises (count). */
export function secondFeatures(levels: Float32Array): { loud: Float64Array; rises: Float64Array } {
  const n = Math.floor(levels.length / PER_SEC);
  const loud = new Float64Array(n);
  const rises = new Float64Array(n);
  for (let s = 0; s < n; s++) {
    const part = Array.from(levels.subarray(s * PER_SEC, (s + 1) * PER_SEC)).sort((a, b) => a - b);
    loud[s] = part[Math.floor(part.length * 0.9)]!;
    for (let i = s * PER_SEC; i < (s + 1) * PER_SEC; i++) {
      // A rise: 9 dB over the quietest of the 0.2 s before, at a level that is not silence.
      let low = Infinity;
      for (let k = Math.max(0, i - 10); k < i; k++) low = Math.min(low, levels[k]!);
      if (levels[i]! > -45 && levels[i]! - low > 9 && (i === 0 || levels[i - 1]! - low <= 9)) rises[s] = rises[s]! + 1;
    }
  }
  return { loud, rises };
}

/**
 * The best `count` stretches of `len` seconds that do not overlap, best
 * first, from 20 ms levels in dB. Only stretches clearly above the clip's
 * average count (score over 0.8 and at least 4 dB louder than its median).
 */
export function findHighlights(levels: Float32Array, o: { len?: number; count?: number } = {}): Highlight[] {
  const len = Math.max(1, Math.round(o.len ?? 8));
  const count = o.count ?? 5;
  const { loud, rises } = secondFeatures(levels);
  if (loud.length < len) return [];
  const zl = zscores(loud);
  const zr = zscores(rises);
  const per = zl.map((v, i) => v + 0.6 * zr[i]!);
  const median = Array.from(loud).sort((a, b) => a - b)[Math.floor(loud.length / 2)]!;
  // Mean score and loudness of each window of `len` seconds.
  const win: { start: number; score: number; louder: number }[] = [];
  let sum = 0;
  let dB = 0;
  for (let i = 0; i < per.length; i++) {
    sum += per[i]!;
    dB += loud[i]!;
    if (i >= len) {
      sum -= per[i - len]!;
      dB -= loud[i - len]!;
    }
    if (i >= len - 1) win.push({ start: i - len + 1, score: sum / len, louder: dB / len - median });
  }
  const picked: Highlight[] = [];
  // Clearly livelier than usual: well above the clip's average and at least 4 dB louder than its middle.
  const order = win.filter((w) => w.score > 0.8 && w.louder >= 4).sort((a, b) => b.score - a.score);
  // Half-covered windows at the edge of a long highlight score about half: keep to the strong ones.
  const floor = 0.6 * (order[0]?.score ?? 0);
  for (const c of order) {
    if (picked.length >= count || c.score < floor) break;
    if (picked.every((p) => Math.abs(p.start - c.start) >= len)) picked.push({ start: c.start, score: c.score });
  }
  return picked;
}

export const useHighlights = create<{ busy: boolean }>(() => ({ busy: false }));

function selectedSoundClip(view: ProjectView): ClipView | null {
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  for (const t of view.tracks) {
    const c = t.clips.find((x) => x.id === id);
    if (c && withSound.has(c.media) && !c.title && !c.freeze && !c.silent) return c;
  }
  return null;
}

/** Put markers on the liveliest stretches of the selected clip. Returns how many. */
export async function markHighlightsOfSelected(o: { len?: number; count?: number } = {}): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useHighlights.getState().busy) return 0;
  const view = session.view();
  const c = selectedSoundClip(view);
  const media = c && view.media.find((m) => m.id === c.media);
  if (!c || !media) {
    useProject.setState({ notice: "Select a clip with sound to find its highlights" });
    return 0;
  }
  const speed = (c.speed ?? 1000) / 1000;
  const span = Math.min(flicksToSeconds(c.duration) * speed, MAX_SECS);
  const total = flicksToSeconds(media.duration);
  const vFrom = flicksToSeconds(c.sourceIn);
  const from = c.reversed ? total - vFrom - span : vFrom;
  useHighlights.setState({ busy: true });
  useProject.setState({ notice: "Listening for highlights…" });
  try {
    const { mono, rate } = await monoOf(media.fingerprint, from, from + span);
    const len = o.len ?? 8;
    const found = findHighlights(windowLevels(mono, rate), { len, ...(o.count !== undefined ? { count: o.count } : {}) });
    if (!found.length) {
      useProject.setState({ notice: "No stretch stands out from the rest of this clip" });
      return 0;
    }
    const start = flicksToSeconds(c.start);
    found.forEach((h, i) => {
      // Reversed clips play the sound backwards: a stretch's timeline start is its end in the file.
      const at = c.reversed ? span - (h.start + len) : h.start;
      session.addMarker(secondsToFlicks(start + Math.max(0, at) / speed), `Highlight ${i + 1}`);
    });
    useProject.setState({ notice: `Marked ${found.length} highlight${found.length === 1 ? "" : "s"}, best first` });
    return found.length;
  } catch (err) {
    useProject.setState({ notice: `Could not find highlights: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useHighlights.setState({ busy: false });
  }
}
