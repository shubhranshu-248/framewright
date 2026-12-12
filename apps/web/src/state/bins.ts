import { create } from "zustand";
import { flicksToSeconds, type MediaView, type ProjectView } from "@framewright/engine-wasm";

/**
 * Media bins (8.15): the media pool shows what matches a search, and a
 * search can be kept as a smart bin. Words in a search all have to match:
 *
 * - `beach` - in the name, a tag or the note
 * - `tag:interview` or `#interview` - has that tag
 * - `kind:video`, `kind:audio`, `kind:still`
 * - `rating>=4`, `rating:5`, `rating<2` (stars)
 * - `dur>10`, `dur<=3` (seconds)
 * - `unused`, `used` (on the timeline or not), `offline` (file not open)
 * - `note:retake` - in the note
 * - `-word` - leaves out what matches `word`
 * - `"two words"` - quotes keep words together
 */

export interface BinContext {
  /** Media ids that have clips on the timeline. */
  used: ReadonlySet<string>;
  /** Fingerprints of files open this session. */
  linked: ReadonlySet<string>;
}

type Cmp = "<" | "<=" | "=" | ">=" | ">";
export type Term =
  | { not: boolean; kind: "text"; text: string }
  | { not: boolean; kind: "tag"; tag: string }
  | { not: boolean; kind: "type"; type: "video" | "audio" | "still" }
  | { not: boolean; kind: "rating"; cmp: Cmp; value: number }
  | { not: boolean; kind: "dur"; cmp: Cmp; value: number }
  | { not: boolean; kind: "used" | "unused" | "offline" }
  | { not: boolean; kind: "note"; text: string };

/** Split on spaces, keeping "quoted words" together. */
export function words(q: string): string[] {
  const out: string[] = [];
  const re = /(-?)(?:(\w+[:<>=]+)?"([^"]*)"?|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) {
    const w = m[4] !== undefined ? m[1]! + m[4] : m[1]! + (m[2] ?? "") + m[3]!;
    if (w && w !== "-") out.push(w);
  }
  return out;
}

const CMP = /^(rating|stars|dur|duration)(<=|>=|<|>|:|=)(\d+(?:\.\d+)?)$/i;

export function parseQuery(q: string): Term[] {
  const terms: Term[] = [];
  for (let w of words(q)) {
    const not = w.startsWith("-") && w.length > 1;
    if (not) w = w.slice(1);
    const lower = w.toLowerCase();
    const cmp = CMP.exec(w);
    if (cmp) {
      const op = (cmp[2] === ":" ? "=" : cmp[2]) as Cmp;
      const field = cmp[1]!.toLowerCase();
      terms.push({ not, kind: field === "rating" || field === "stars" ? "rating" : "dur", cmp: op, value: Number(cmp[3]) });
    } else if (lower.startsWith("tag:") && w.length > 4) terms.push({ not, kind: "tag", tag: w.slice(4).toLowerCase() });
    else if (w.startsWith("#") && w.length > 1) terms.push({ not, kind: "tag", tag: w.slice(1).toLowerCase() });
    else if (lower === "kind:video" || lower === "kind:audio" || lower === "kind:still") terms.push({ not, kind: "type", type: lower.slice(5) as "video" | "audio" | "still" });
    else if (lower === "unused" || lower === "used" || lower === "offline") terms.push({ not, kind: lower });
    else if (lower.startsWith("note:") && w.length > 5) terms.push({ not, kind: "note", text: w.slice(5).toLowerCase() });
    else terms.push({ not, kind: "text", text: lower });
  }
  return terms;
}

function compare(a: number, cmp: Cmp, b: number): boolean {
  switch (cmp) {
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case "=":
      return a === b;
    case ">=":
      return a >= b;
    case ">":
      return a > b;
  }
}

function hit(m: MediaView, t: Term, ctx: BinContext): boolean {
  const tags = (m.tags ?? []).map((x) => x.toLowerCase());
  switch (t.kind) {
    case "text":
      return m.name.toLowerCase().includes(t.text) || tags.some((x) => x.includes(t.text)) || (m.note ?? "").toLowerCase().includes(t.text);
    case "tag":
      return tags.includes(t.tag);
    case "type":
      return t.type === "still" ? !!m.still : t.type === "video" ? m.hasVideo && !m.still : !m.hasVideo && m.hasAudio;
    case "rating":
      return compare(m.rating ?? 0, t.cmp, t.value);
    case "dur":
      return compare(flicksToSeconds(m.duration), t.cmp, t.value);
    case "used":
      return ctx.used.has(m.id);
    case "unused":
      return !ctx.used.has(m.id);
    case "offline":
      return !ctx.linked.has(m.fingerprint);
    case "note":
      return (m.note ?? "").toLowerCase().includes(t.text);
  }
}

export function matches(m: MediaView, terms: readonly Term[], ctx: BinContext): boolean {
  return terms.every((t) => hit(m, t, ctx) !== t.not);
}

export function usedMedia(view: ProjectView): Set<string> {
  const used = new Set<string>();
  for (const t of view.tracks) for (const c of t.clips) if (c.media) used.add(c.media);
  return used;
}

export interface Bin {
  /** "all", "builtin:...", "tag:..." or a smart bin's id. */
  key: string;
  name: string;
  query: string;
  smart?: boolean;
}

export const BUILT_IN_BINS: Bin[] = [
  { key: "all", name: "All media", query: "" },
  { key: "builtin:video", name: "Video", query: "kind:video" },
  { key: "builtin:audio", name: "Audio", query: "kind:audio" },
  { key: "builtin:still", name: "Stills", query: "kind:still" },
  { key: "builtin:unused", name: "Not on the timeline", query: "unused" },
  { key: "builtin:rated", name: "Rated 4 stars or more", query: "rating>=4" },
];

/** Quote a tag for a search when it has spaces. */
export function tagQuery(tag: string): string {
  return /\s/.test(tag) ? `tag:"${tag}"` : `tag:${tag}`;
}

/** Every tag used in the project, sorted, first spelling kept. */
export function allTags(view: ProjectView): string[] {
  const seen = new Map<string, string>();
  for (const m of view.media) for (const t of m.tags ?? []) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Built-in bins, one per tag, then the project's smart bins. */
export function binsOf(view: ProjectView): { builtIn: Bin[]; tags: Bin[]; smart: Bin[] } {
  return {
    builtIn: BUILT_IN_BINS,
    tags: allTags(view).map((t) => ({ key: tagBinKey(t), name: t, query: tagQuery(t) })),
    smart: (view.bins ?? []).map((b) => ({ key: b.id, name: b.name, query: b.query, smart: true })),
  };
}

/** "Interview, b-roll" to ["Interview", "b-roll"]. */
export function splitTags(text: string): string[] {
  return text
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export function stars(n: number): string {
  return "★".repeat(Math.max(0, Math.min(5, n)));
}

/** The bin the media pool shows (shared so Clip info's tags can open one). */
export const useBinPick = create<{ key: string; pick(key: string): void }>((set) => ({
  key: "all",
  pick: (key) => set({ key }),
}));

/** The key of the bin that holds everything tagged `tag`. */
export function tagBinKey(tag: string): string {
  return `tag:${tag.toLowerCase()}`;
}
