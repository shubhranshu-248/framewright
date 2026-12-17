import { flicksToSeconds, secondsToFlicks, type ProjectView, type TrackView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { spokenTimes, wordsOf } from "../player/title-anim";
import { player } from "../player/playback-store";
import { useProject } from "./project";

/**
 * Text-based editing (8.5): the words of a caption track laid out as a
 * transcript. Cutting words takes that stretch out of every unlocked track
 * and closes up, so the picture, the sound and the captions stay in step.
 */

export interface TranscriptWord {
  /** Caption clip the word belongs to. */
  clip: string;
  text: string;
  /** Timeline seconds. */
  start: number;
  end: number;
  filler: boolean;
  /** Paced by length, not heard (the caption was retyped or imported). */
  estimated: boolean;
}

export interface TranscriptLine {
  clip: string;
  start: number;
  words: TranscriptWord[];
}

/** Hesitations safe to cut in any context. Words like "like" or "so" are left alone: they are often meant. */
const FILLERS = new Set(["um", "umm", "uhm", "uh", "uhh", "er", "erm", "err", "ah", "ahh", "hmm", "hm", "mm", "mmm", "mhm", "eh"]);

export function isFiller(word: string): boolean {
  return FILLERS.has(word.toLowerCase().replace(/[^\p{L}]/gu, ""));
}

/** Video tracks holding titles, captions with word times first, then by how many titles. */
export function captionTracks(view: ProjectView | null): TrackView[] {
  if (!view) return [];
  const score = (t: TrackView) => {
    const titles = t.clips.filter((c) => c.title);
    return titles.some((c) => c.title?.words?.length) ? 1e6 + titles.length : titles.length;
  };
  return view.tracks.filter((t) => t.kind === "video" && t.clips.some((c) => c.title?.text.trim())).sort((a, b) => score(b) - score(a));
}

export function transcriptOf(track: TrackView | undefined): TranscriptLine[] {
  if (!track) return [];
  const lines: TranscriptLine[] = [];
  for (const c of track.clips) {
    const t = c.title;
    if (!t?.text.trim()) continue;
    const start = flicksToSeconds(c.start);
    const len = flicksToSeconds(c.duration);
    const texts = wordsOf(t.text);
    const real = t.words && t.words.length === texts.length;
    const starts = spokenTimes(t, len);
    const words = texts.map((text, i): TranscriptWord => {
      const s = start + starts[i]!;
      const e = real ? start + t.words![i]![1] / 1000 : start + (starts[i + 1] ?? len);
      return { clip: c.id, text, start: s, end: Math.max(s, e), filler: isFiller(text), estimated: !real };
    });
    lines.push({ clip: c.id, start, words });
  }
  return lines;
}

/** A small margin kept round a cut so the next word's attack is not clipped. */
const LEAD = 0.04;
const TAIL = 0.12;

/**
 * The stretches to cut for some words of the transcript (by index into
 * `all`, in time order). Runs of picked words go as one stretch, pause
 * between them included; each stretch reaches into the pause either side
 * but never into a word that stays.
 */
export function wordRanges(all: readonly TranscriptWord[], picked: ReadonlySet<number>): [number, number][] {
  const out: [number, number][] = [];
  const idx = [...picked].filter((i) => i >= 0 && i < all.length).sort((a, b) => a - b);
  for (let k = 0; k < idx.length; ) {
    let j = k;
    while (j + 1 < idx.length && idx[j + 1] === idx[j]! + 1) j++;
    const first = all[idx[k]!]!;
    const last = all[idx[j]!]!;
    const prev = all[idx[k]! - 1];
    const next = all[idx[j]! + 1];
    const a = Math.max(prev ? prev.end : 0, first.start - LEAD);
    const b = next ? Math.min(next.start, last.end + TAIL) : last.end + TAIL;
    if (b > a) out.push([a, b]);
    k = j + 1;
  }
  return out;
}

/** Pauses between words longer than `min` seconds, keeping `keep` seconds of breath either side. */
export function pauseRanges(all: readonly TranscriptWord[], min = 1, keep = 0.25): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1]!.end + keep;
    const b = all[i]!.start - keep;
    if (all[i]!.start - all[i - 1]!.end >= min && b > a) out.push([a, b]);
  }
  return out;
}

export type LeftTab = "media" | "elements" | "transcript" | "history";

/** Which panel the Edit page's left column shows. */
export const useEditLeftTab = create<{ tab: LeftTab }>(() => ({ tab: "media" }));

export const useTranscript = create<{ track: string | null; picked: Set<number>; anchor: number | null }>(() => ({ track: null, picked: new Set(), anchor: null }));

/** Take the stretches out of the timeline in one undo step; says what happened. */
export function cutStretches(ranges: readonly [number, number][], label: string, what: string): number {
  const session = useProject.getState().session;
  if (!session || !ranges.length) return 0;
  try {
    const removed = flicksToSeconds(session.removeRanges(ranges.map(([a, b]) => [secondsToFlicks(a), secondsToFlicks(b)] as const), label));
    useTranscript.setState({ picked: new Set(), anchor: null });
    useProject.setState({ notice: `${what} (${removed.toFixed(1)} s shorter)` });
    return removed;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}

export function seekTo(t: number): void {
  void player()?.seek(t);
}
