import { create } from "zustand";
import { flicksToSeconds, type ProjectView, type TitleStyle } from "@framewright/engine-wasm";

/**
 * Find and replace across every title and caption on the timeline (Ctrl+H):
 * fix a misheard name in fifty captions at once. Replacing is one undo step.
 */
export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

export interface TitleMatch {
  clipId: string;
  /** Timeline seconds where the title starts. */
  start: number;
  text: string;
  count: number;
}

/** The pattern for `find`, or null when there is nothing to look for. */
export function findPattern(find: string, o: FindOptions): RegExp | null {
  if (!find) return null;
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Unicode letters and digits, so whole words work in Hindi and other scripts too.
  const body = o.wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped;
  return new RegExp(body, `gu${o.matchCase ? "" : "i"}`);
}

/** How many times `find` is in `text`. */
export function countIn(text: string, find: string, o: FindOptions): number {
  const re = findPattern(find, o);
  return re ? (text.match(re)?.length ?? 0) : 0;
}

/**
 * `text` with every `find` replaced. Without "match case", a replacement for
 * a word typed in capitals or with a capital first letter follows that case.
 */
export function replaceIn(text: string, find: string, replace: string, o: FindOptions): string {
  const re = findPattern(find, o);
  if (!re) return text;
  return text.replace(re, (hit) => (o.matchCase ? replace : followCase(hit, replace)));
}

function followCase(hit: string, replace: string): string {
  const letters = hit.replace(/[^\p{L}]/gu, "");
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return replace.toUpperCase();
  const first = hit.charAt(0);
  if (first !== first.toLowerCase() && first === first.toUpperCase()) return replace.charAt(0).toUpperCase() + replace.slice(1);
  return replace;
}

/** Titles holding `find`, in timeline order. */
export function titleMatches(view: ProjectView, find: string, o: FindOptions): TitleMatch[] {
  const out: TitleMatch[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      const text = c.title?.text;
      if (!text) continue;
      const count = countIn(text, find, o);
      if (count > 0) out.push({ clipId: c.id, start: flicksToSeconds(c.start), text, count });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The title changes that replace `find` everywhere (or only in `only`), ready for setTitles. */
export function replacements(view: ProjectView, find: string, replace: string, o: FindOptions, only?: ReadonlySet<string>): [string, TitleStyle][] {
  const out: [string, TitleStyle][] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      if (!c.title || (only && !only.has(c.id))) continue;
      const text = replaceIn(c.title.text, find, replace, o);
      if (text !== c.title.text) out.push([c.id, { ...c.title, text }]);
    }
  }
  return out;
}

interface FindState {
  open: boolean;
  set: (open: boolean) => void;
}

export const useFindReplace = create<FindState>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));
