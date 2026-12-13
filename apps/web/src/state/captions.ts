import { FLICKS_PER_SECOND, type SubtitleCue } from "@framewright/engine-wasm";
import type { AsrWord } from "../ai/asr-protocol";
import { quietLevel, windowLevels } from "./silences";

/** Whisper listens to at most 30 s at a time; cut a little before so nothing is lost. */
const MAX_WINDOW = 28;
/** Loudness windows in windowLevels() are 20 ms. */
const LEVEL_SECS = 0.02;

/**
 * Where to cut long audio into windows Whisper can take: near the end of
 * each 28 s stretch, at its quietest moment, so a word is never cut in
 * half. Stretches with no sound above the clip's quiet level are left out,
 * which saves time and stops Whisper inventing words in silence.
 * Returns [from, to) in samples.
 */
export function planWindows(mono: Float32Array, rate: number, max = MAX_WINDOW): [number, number][] {
  const levels = windowLevels(mono, rate);
  const quiet = quietLevel(levels);
  const per = Math.max(1, Math.round(LEVEL_SECS * rate));
  const maxW = Math.floor(max / LEVEL_SECS);
  const out: [number, number][] = [];
  let a = 0;
  while (a < levels.length) {
    let b = levels.length;
    if (b - a > maxW) {
      // The quietest 20 ms in the last half of the window; the latest one on a tie.
      let cut = a + maxW - 1;
      for (let w = a + Math.floor(maxW / 2); w < a + maxW; w++) if (levels[w]! <= levels[cut]!) cut = w;
      b = cut + 1;
    }
    let loud = false;
    for (let w = a; w < b && !loud; w++) loud = levels[w]! >= quiet + 6;
    if (loud) out.push([a * per, Math.min(mono.length, b * per)]);
    a = b;
  }
  // Sound shorter than a level window at the very end still belongs to the last window.
  const last = out[out.length - 1];
  if (last && levels.length * per < mono.length && last[1] === levels.length * per) last[1] = mono.length;
  return out;
}

export type CaptionLength = "short" | "standard";

interface Limits {
  /** Letters per line. */
  chars: number;
  lines: number;
  words: number;
  /** Longest a caption stays up, seconds. */
  secs: number;
}

const LIMITS: Record<CaptionLength, Limits> = {
  // Punchy social captions: a few words at a time, one line.
  short: { chars: 22, lines: 1, words: 4, secs: 2.5 },
  // Broadcast-style subtitles: up to two lines of 42.
  standard: { chars: 42, lines: 2, words: 16, secs: 6 },
};

/** A pause this long starts a new caption. */
const GAP = 0.7;
/** Captions stay up this much after the last word, if nothing follows. */
const HOLD = 0.25;
/** No caption flashes by quicker than this, if there is room. */
const MIN_SECS = 0.7;

export interface Caption {
  start: number;
  end: number;
  text: string;
  /** When each word is said: [start, end] ms from the caption's start. */
  words?: [number, number][];
}

/** Whisper sometimes loops on a word ("you you you you"); keep at most two in a row. */
export function dropLoops(words: readonly AsrWord[]): AsrWord[] {
  const out: AsrWord[] = [];
  const key = (w: AsrWord) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  for (const w of words) {
    const n = out.length;
    if (n >= 2 && key(out[n - 1]!) === key(w) && key(out[n - 2]!) === key(w) && key(w)) continue;
    out.push(w);
  }
  return out;
}

/** Split a caption's words into at most `lines` lines of about equal length. */
export function balanceLines(words: readonly string[], chars: number, lines: number): string {
  const one = words.join(" ");
  if (lines < 2 || one.length <= chars) return one;
  // The split that makes the longer line shortest.
  let best = 1;
  let bestLen = Infinity;
  for (let i = 1; i < words.length; i++) {
    const l = Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length);
    if (l < bestLen) {
      bestLen = l;
      best = i;
    }
  }
  return `${words.slice(0, best).join(" ")}\n${words.slice(best).join(" ")}`;
}

/** Group timed words into captions that read well and keep pace with the speech. */
export function wordsToCaptions(input: readonly AsrWord[], length: CaptionLength = "standard"): Caption[] {
  const lim = LIMITS[length];
  const words = dropLoops([...input].sort((a, b) => a.start - b.start));
  const groups: AsrWord[][] = [];
  let cur: AsrWord[] = [];
  const textLen = (ws: readonly AsrWord[]) => ws.map((w) => w.text).join(" ").length;
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const full = textLen([...cur, w]) > lim.chars * lim.lines || cur.length >= lim.words;
      const long = w.end - cur[0]!.start > lim.secs;
      const pause = w.start - prev.end > GAP;
      const sentence = /[.?!…。？！]$/.test(prev.text) && textLen(cur) >= lim.chars * 0.4;
      const clause = /[,;:，、]$/.test(prev.text) && textLen(cur) >= lim.chars * lim.lines * 0.6;
      if (full || long || pause || sentence || clause) {
        groups.push(cur);
        cur = [];
      }
    }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);
  const out: Caption[] = [];
  groups.forEach((g, i) => {
    const next = groups[i + 1]?.[0]?.start ?? Infinity;
    const start = g[0]!.start;
    let end = Math.min(next, g[g.length - 1]!.end + HOLD);
    if (end - start < MIN_SECS) end = Math.min(next, start + MIN_SECS);
    if (end <= start) return;
    const span = Math.round((end - start) * 1000);
    let last = 0;
    const words = g.map((w): [number, number] => {
      const a = Math.max(last, Math.min(span, Math.round((w.start - start) * 1000)));
      const b = Math.max(a, Math.min(span, Math.round((w.end - start) * 1000)));
      last = a;
      return [a, b];
    });
    // A word with a space inside ("New York" from some tokenisers) is split by the
    // titles, so its times would not line up; leave such captions paced by length.
    const tokens = g.map((w) => w.text.replace(/\s+/g, " ").trim());
    const timed = tokens.every((t) => t && !t.includes(" "));
    out.push({ start, end, text: balanceLines(tokens, lim.chars, lim.lines), ...(timed ? { words } : {}) });
  });
  return out;
}

/** A stretch of the listened-to audio and where it sits on the timeline. */
export interface Placement {
  /** Seconds into the audio sent to the model. */
  from: number;
  to: number;
  /** Timeline seconds the stretch starts at. */
  at: number;
  /** Media seconds per timeline second (clip speed). */
  speed: number;
}

/** Move words from audio time to timeline time; words outside every stretch are dropped. */
export function placeWords(words: readonly AsrWord[], places: readonly Placement[]): AsrWord[] {
  const out: AsrWord[] = [];
  for (const w of words) {
    const mid = (w.start + w.end) / 2;
    const p = places.find((x) => mid >= x.from && mid < x.to);
    if (!p) continue;
    const map = (s: number) => p.at + (Math.min(p.to, Math.max(p.from, s)) - p.from) / p.speed;
    out.push({ text: w.text, start: map(w.start), end: map(w.end) });
  }
  return out;
}

export function captionsToCues(caps: readonly Caption[]): SubtitleCue[] {
  return caps.map((c) => ({
    start: Math.round(c.start * FLICKS_PER_SECOND),
    duration: Math.max(1, Math.round((c.end - c.start) * FLICKS_PER_SECOND)),
    text: c.text,
    ...(c.words ? { words: c.words } : {}),
  }));
}
