import { flicksToSeconds, secondsToFlicks, type ClipView, type LevelKey, type ProjectView } from "@framewright/engine-wasm";
import { keySecs, levelAt, sourceAt, timelineAt } from "../player/keyframes";
import { useProject } from "./project";
import type { TranscriptWord } from "./transcript";

/**
 * Bleep words (from the transcript): a 1 kHz tone over each word on a new
 * "Bleeps" track, and the sound under it dipped to silence, as one undo step.
 */

/** Length of the tone file; longer stretches repeat it. */
export const TONE_SECS = 2;
export const TONE_HZ = 1000;
/** Quietest volume, millibels (the engine's floor). */
export const SILENT_MB = -6000;
/** Margin added either side of each word. */
const PAD = 0.03;
/** How fast the speech dips in and out, seconds. */
const RAMP = 0.01;

/** A word as compared for "the same word": lower case, letters and digits only. */
export function wordKey(w: string): string {
  return w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Indices of every word in `all` that is the same word as one of the picked ones. */
export function sameWords(all: readonly TranscriptWord[], picked: ReadonlySet<number>): Set<number> {
  const keys = new Set([...picked].map((i) => all[i]).filter((w): w is TranscriptWord => !!w).map((w) => wordKey(w.text)).filter(Boolean));
  const out = new Set<number>();
  all.forEach((w, i) => keys.has(wordKey(w.text)) && out.add(i));
  return out;
}

/** The stretches (seconds) to bleep for these words: padded, in order, touching ones joined. */
export function bleepRanges(words: readonly { start: number; end: number }[], pad = PAD): [number, number][] {
  const spans = words.map((w) => [Math.max(0, w.start - pad), w.end + pad] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b);
    else if (b > a) out.push([a, b]);
  }
  return out;
}

/** A sine tone with 5 ms fades, about -9 dBFS. */
export function toneSamples(secs: number, rate: number, hz = TONE_HZ): Float32Array {
  const n = Math.round(secs * rate);
  const fade = Math.round(rate * 0.005);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = 0.35 * env * Math.sin((2 * Math.PI * hz * i) / rate);
  }
  return out;
}

/** Whether a clip's own sound plays. */
function hasSound(view: ProjectView, kind: "video" | "audio", c: ClipView): boolean {
  if (c.title || c.adjustment || c.freeze || c.silent || !c.media) return false;
  if (kind === "audio") return true;
  return !!view.media.find((m) => m.id === c.media)?.hasAudio;
}

/**
 * The clip's volume keys with the speech dipped to silence over `ranges`
 * (timeline seconds), or null when no range touches the clip. Keys already
 * inside a dip are dropped; elsewhere the clip sounds as before.
 */
export function mutedKeys(c: ClipView, ranges: readonly [number, number][]): LevelKey[] | null {
  if (c.reversed) return null;
  const start = flicksToSeconds(c.start);
  const end = start + flicksToSeconds(c.duration);
  const hits = ranges.map(([a, b]) => [Math.max(a, start), Math.min(b, end)] as const).filter(([a, b]) => b > a);
  if (!hits.length) return null;
  const old = c.volumeKeys ?? [];
  const base = (t: number) => levelAt(old, keySecs(c, t)) ?? c.volumeMb;
  const inside = (t: number) => hits.some(([a, b]) => t >= a - RAMP && t <= b + RAMP);
  const keys: LevelKey[] = old.filter((k) => !inside(timelineAt(c, k.at)));
  for (const [a, b] of hits) {
    const before = Math.max(start, a - RAMP);
    const after = Math.min(end, b + RAMP);
    if (before < a) keys.push({ at: sourceAt(c, before), value: base(before) });
    keys.push({ at: sourceAt(c, a), value: SILENT_MB });
    keys.push({ at: sourceAt(c, b), value: SILENT_MB });
    if (after > b) keys.push({ at: sourceAt(c, after), value: base(after) });
  }
  keys.sort((x, y) => x.at - y.at);
  return keys.filter((k, i) => i === 0 || k.at !== keys[i - 1]!.at);
}

/** Volume key edits for every sounding clip on an unlocked track under `ranges`. */
export function muteEdits(view: ProjectView, ranges: readonly [number, number][]): { clip: string; keys: LevelKey[] }[] {
  const out: { clip: string; keys: LevelKey[] }[] = [];
  for (const t of view.tracks) {
    if (t.locked) continue;
    for (const c of t.clips) {
      if (!hasSound(view, t.kind, c)) continue;
      const keys = mutedKeys(c, ranges);
      if (keys) out.push({ clip: c.id, keys });
    }
  }
  return out;
}

/** Bleep these words; says what happened. Returns how many stretches were bleeped. */
export async function bleepWords(words: readonly TranscriptWord[]): Promise<number> {
  const ranges = bleepRanges(words);
  if (!ranges.length) return 0;
  try {
    const { bleepToneMedia } = await import("./library/add");
    const tone = await bleepToneMedia();
    const session = useProject.getState().session;
    if (!session) return 0;
    const view = session.view();
    session.bleep(
      tone,
      ranges.map(([a, b]) => [secondsToFlicks(a), secondsToFlicks(b)] as const),
      muteEdits(view, ranges),
    );
    useProject.setState({ notice: `Bleeped ${words.length} word${words.length === 1 ? "" : "s"}` });
    return ranges.length;
  } catch (e) {
    useProject.setState({ notice: `Could not bleep: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
}
