import { create } from "zustand";

/** Reading speeds offered, in words per minute. */
export const PROMPTER_SPEEDS = [110, 130, 150, 170, 190] as const;

const KEY = "fw.teleprompter";

interface Prompter {
  script: string;
  wpm: number;
}

function load(): Prompter {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prompter>;
    const wpm = PROMPTER_SPEEDS.includes(raw.wpm as (typeof PROMPTER_SPEEDS)[number]) ? (raw.wpm as number) : 150;
    return { script: typeof raw.script === "string" ? raw.script.slice(0, 20000) : "", wpm };
  } catch {
    return { script: "", wpm: 150 };
  }
}

/** The voice-over script and reading speed, kept on this device. */
export const usePrompter = create<Prompter>(() => (typeof localStorage === "undefined" ? { script: "", wpm: 150 } : load()));

usePrompter.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ script: s.script, wpm: s.wpm }));
  } catch {
    // Storage full or blocked: the script just is not kept.
  }
});

/** Words in a script. */
export function wordCount(script: string): number {
  return script.split(/\s+/).filter(Boolean).length;
}

/** Seconds a script takes to read at `wpm`. */
export function readingSecs(script: string, wpm: number): number {
  return (wordCount(script) / Math.max(1, wpm)) * 60;
}

/**
 * How far through the script the reader should be after `elapsed` seconds
 * (0..1). The first two seconds hold still so the reader can start.
 */
export function prompterProgress(script: string, wpm: number, elapsed: number, lead = 2): number {
  const secs = readingSecs(script, wpm);
  if (secs <= 0) return 0;
  return Math.min(1, Math.max(0, (elapsed - lead) / secs));
}

/** Where the reading line sits, as a share of the teleprompter's height. */
export const READING_LINE = 0.35;

/**
 * How far down (px) to place the script text in a box `boxH` tall, for text
 * `textH` tall at progress `p`: the first line starts on the reading line and
 * the last one ends there.
 */
export function prompterOffset(boxH: number, textH: number, p: number): number {
  return Math.round(boxH * READING_LINE - p * textH);
}
