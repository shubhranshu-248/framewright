import type { SubtitleCue, TitleStyle, TrackView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { mtLanguageName, mtRoute } from "../ai/translate-models";
import { balanceLines } from "./captions";
import { useProject } from "./project";
import { useTranscript } from "./transcript";

export type TranslateStage =
  | { kind: "idle" }
  | { kind: "loading"; step: number; steps: number; loaded: number; total: number }
  | { kind: "translating"; done: number; total: number }
  | { kind: "done"; count: number; track: string }
  | { kind: "error"; message: string };

export const useTranslateCaptions = create<{ stage: TranslateStage; abort: AbortController | null }>(() => ({ stage: { kind: "idle" }, abort: null }));

/** The captions of a track in time order: where each sits and its text. */
export function captionsOf(track: TrackView): { start: number; duration: number; text: string; style: TitleStyle }[] {
  return track.clips
    .filter((c) => c.title?.text.trim())
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ start: c.start, duration: c.duration, text: c.title!.text, style: c.title! }));
}

/** A caption as one line for the model: line breaks and runs of spaces become one space. */
export function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Lay a translation out like the caption it came from: as many lines (one
 * or two), balanced, a little longer allowed since translations often are.
 * Scripts written without spaces stay on one line.
 */
export function relayout(translated: string, original: string): string {
  const lines = original.split("\n");
  const words = flatten(translated).split(" ").filter(Boolean);
  if (lines.length < 2 || words.length < 2) return words.join(" ");
  const longest = Math.max(...lines.map((l) => l.trim().length));
  return balanceLines(words, Math.max(24, Math.round(longest * 1.15)), 2);
}

/** "Captions (English)" in Hindi is "Captions (Hindi)"; any other name gets the language added. */
export function translatedName(name: string, to: string): string {
  return `${name.replace(/\s*\([^)]*\)\s*$/, "").trim() || "Captions"} (${mtLanguageName(to)})`;
}

/** Title style for the new track: the source's look, without its text or word times. */
function styleOf(s: TitleStyle): TitleStyle {
  const { words: _w, ...rest } = s as TitleStyle & { words?: unknown };
  return { ...rest, text: "" };
}

/**
 * Translate every caption on a track into another language and put the
 * result on a new track with the same timing, hiding the original so only
 * one language shows (its eye brings it back), in one undo step. The new
 * captions are ordinary titles: retype any line the model got wrong.
 */
export async function translateCaptions(trackId: string, from: string, to: string): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useTranslateCaptions.getState().abort) return 0;
  const set = (stage: TranslateStage) => useTranslateCaptions.setState({ stage });
  const track = session.view().tracks.find((t) => t.id === trackId);
  const caps = track ? captionsOf(track) : [];
  if (!track || !caps.length) {
    set({ kind: "error", message: "This track has no captions to translate" });
    return 0;
  }
  const route = mtRoute(from, to);
  if (!route) {
    set({ kind: "error", message: `${mtLanguageName(from)} to ${mtLanguageName(to)} is not available yet` });
    return 0;
  }
  const abort = new AbortController();
  useTranslateCaptions.setState({ abort, stage: { kind: "loading", step: 0, steps: route.length, loaded: 0, total: 0 } });
  try {
    // Repeated lines ("Thank you.") are translated once.
    const flat = caps.map((c) => flatten(c.text));
    const unique = [...new Set(flat)];
    const { translateTexts } = await import("../ai/translate");
    const out = await translateTexts(
      { route, texts: unique },
      (p) => {
        if (p.stage === "loading") set({ kind: "loading", step: p.step, steps: route.length, loaded: p.loaded, total: p.total });
        else set({ kind: "translating", done: p.done, total: p.total });
      },
      abort.signal,
    );
    const map = new Map(unique.map((t, i) => [t, out[i] ?? ""]));
    const cues: SubtitleCue[] = [];
    caps.forEach((c, i) => {
      const text = relayout(map.get(flat[i]!) ?? "", c.text);
      if (text) cues.push({ start: c.start, duration: c.duration, text });
    });
    if (!cues.length) {
      set({ kind: "error", message: "The model gave back no text. Try another language pair." });
      return 0;
    }
    const name = translatedName(track.name, to);
    const id = session.importTranslation(name, cues, styleOf(caps[0]!.style), track.id);
    if (id) useTranscript.setState({ track: id, picked: new Set(), anchor: null });
    set({ kind: "done", count: cues.length, track: name });
    useProject.setState({ notice: `Translated ${cues.length} caption${cues.length === 1 ? "" : "s"} into ${mtLanguageName(to)}` });
    return cues.length;
  } catch (e) {
    if (abort.signal.aborted) set({ kind: "idle" });
    else set({ kind: "error", message: friendlyMt(e) });
    return 0;
  } finally {
    useTranslateCaptions.setState({ abort: null });
  }
}

export function friendlyMt(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed|err_|http 4|http 5|status: 4|status: 5/i.test(m)) return "Could not download the translation model. Check the internet connection and try again.";
  if (/out of memory|oom|allocation/i.test(m)) return "Not enough memory to translate. Close other tabs and try again.";
  if (/quota/i.test(m)) return "Not enough storage space for the model. Free some space in Storage.";
  return `Could not translate: ${m}`;
}

export function cancelTranslation(): void {
  useTranslateCaptions.getState().abort?.abort();
}
