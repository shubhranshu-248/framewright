import type { TranscriptWord } from "./transcript";

/**
 * Retakes: a speaker who stumbles usually stops and says the line again.
 * The earlier, broken takes are found in the transcript so they can be cut
 * in one go, keeping the last take of each line.
 *
 * The words are split into phrases at pauses and sentence ends. A phrase is
 * an earlier take of the phrase right after it when that one starts with the
 * same words (a false start, "So today we... So today we're going to"), or
 * says mostly the same thing over again.
 */

/** A pause this long (seconds) ends a phrase. */
export const PHRASE_GAP = 0.7;
/** Takes further apart than this (seconds) are not treated as retakes. */
export const RETAKE_WITHIN = 10;
/** Share of an earlier take's words that must come again, in order, in the later one. */
export const SAME_SHARE = 0.7;

/** Lower case, letters and digits only ("We're," and "were" stay apart: "we're" vs "were"). */
export function norm(word: string): string {
  return word.toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}']/gu, "");
}

/** Word indices of each phrase, in order. */
export function phrases(all: readonly TranscriptWord[], gap = PHRASE_GAP): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  all.forEach((w, i) => {
    const prev = all[i - 1];
    if (cur.length && prev && (w.start - prev.end >= gap || /[.?!]["”’)]*$/.test(prev.text))) {
      out.push(cur);
      cur = [];
    }
    cur.push(i);
  });
  if (cur.length) out.push(cur);
  return out;
}

/** The words that count when comparing takes: no fillers, no empty tokens. */
function spoken(all: readonly TranscriptWord[], p: readonly number[]): string[] {
  return p.filter((i) => !all[i]!.filler).map((i) => norm(all[i]!.text)).filter(Boolean);
}

/** Length of the longest run of `a`'s words found in order in `b`. */
function lcs(a: readonly string[], b: readonly string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let j = 0; j < b.length; j++) row[j + 1] = x === b[j] ? prev[j]! + 1 : Math.max(prev[j + 1]!, row[j]!);
    prev = row;
  }
  return prev[b.length]!;
}

/**
 * Whether phrase `a` (said first) is an earlier take of phrase `b`.
 * `finished`: `a` ended as a full sentence (. ? !), so sharing its first
 * words alone ("I love the red one. I love the blue one.") is no retake.
 */
export function isRetake(a: readonly string[], b: readonly string[], finished = false): boolean {
  if (a.length < 2 || b.length < 2) return false;
  // A false start: the later take begins with the earlier one's first words.
  // Its last word may have been cut off ("we" for "we're", "gonn" for "gonna").
  const head = Math.min(3, a.length);
  if (!finished && a.slice(0, head).every((w, i) => w === b[i] || (i === head - 1 && w.length >= 2 && b[i]!.startsWith(w)))) return true;
  // The same line again, a little different. A finished sentence must be
  // matched both ways, so a longer line that only starts alike stays.
  if (a.length < 3) return false;
  const same = lcs(a, b);
  return same / a.length >= SAME_SHARE && (!finished || same / b.length >= SAME_SHARE);
}

/** Word indices of every earlier take, to cut; the last take of each line stays. */
export function findRetakes(all: readonly TranscriptWord[]): Set<number> {
  const ps = phrases(all);
  const words = ps.map((p) => spoken(all, p));
  const out = new Set<number>();
  for (let i = 0; i + 1 < ps.length; i++) {
    const a = ps[i]!;
    const b = ps[i + 1]!;
    const apart = all[b[0]!]!.start - all[a[a.length - 1]!]!.end;
    const finished = /[.?!]["”’)]*$/.test(all[a[a.length - 1]!]!.text);
    if (apart > RETAKE_WITHIN || !isRetake(words[i]!, words[i + 1]!, finished)) continue;
    for (const k of a) out.add(k);
  }
  return out;
}
