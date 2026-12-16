import { FLICKS_PER_SECOND, type ClipView, type ProjectView, type TitleStyle } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Quick fixes for a whole caption track: move every caption earlier or
 * later (subtitles that run out of step with the speech), change the case
 * of all of them, and find captions shown too briefly to read.
 */

/** Characters a second above which a caption is hard to read (a common subtitling limit for adults). */
export const FAST_CPS = 20;

export type CaseMode = "upper" | "lower" | "sentence";

function captionsOn(view: ProjectView, track: string): ClipView[] {
  return (view.tracks.find((t) => t.id === track)?.clips ?? []).filter((c) => c.title?.text.trim());
}

/** The moves that shift every caption on `track` by `secs` (never before 0), and the shift that applies. */
export function shiftPlan(view: ProjectView, track: string, secs: number): { items: { clip: string; track: string; start: number }[]; applied: number } {
  const caps = captionsOn(view, track);
  if (!caps.length) return { items: [], applied: 0 };
  const first = Math.min(...caps.map((c) => c.start));
  const by = Math.max(Math.round(secs * FLICKS_PER_SECOND), -first);
  return { items: by === 0 ? [] : caps.map((c) => ({ clip: c.id, track, start: c.start + by })), applied: by / FLICKS_PER_SECOND };
}

/** `text` in upper, lower or sentence case ("i" on its own stays "I" in sentence case). */
export function withCase(text: string, mode: CaseMode): string {
  if (mode === "upper") return text.toLocaleUpperCase();
  if (mode === "lower") return text.toLocaleLowerCase();
  let start = true;
  return text
    .toLocaleLowerCase()
    .replace(/\p{L}+|[.?!]+/gu, (m) => {
      if (/^[.?!]+$/.test(m)) {
        start = true;
        return m;
      }
      const out = start || m === "i" ? m[0]!.toLocaleUpperCase() + m.slice(1) : m;
      start = false;
      return out;
    })
    .replace(/\bi(?=['’](m|ll|ve|d)\b)/g, "I");
}

/** The title edits that change every caption on `track` to `mode`; unchanged ones are left out. */
export function casePlan(view: ProjectView, track: string, mode: CaseMode): [string, TitleStyle][] {
  return captionsOn(view, track).flatMap((c) => {
    const text = withCase(c.title!.text, mode);
    return text === c.title!.text ? [] : [[c.id, { ...c.title!, text }] as [string, TitleStyle]];
  });
}

/** Characters (not spaces) a second a caption asks the viewer to read. */
export function readingSpeed(c: Pick<ClipView, "duration" | "title">): number {
  const chars = (c.title?.text ?? "").replace(/\s+/g, "").length;
  const secs = c.duration / FLICKS_PER_SECOND;
  return secs > 0 ? chars / secs : Infinity;
}

/** Captions on `track` faster than `cps` to read, in time order. */
export function fastCaptions(view: ProjectView, track: string, cps = FAST_CPS): ClipView[] {
  return captionsOn(view, track)
    .filter((c) => readingSpeed(c) > cps)
    .sort((a, b) => a.start - b.start);
}

function report(e: unknown): void {
  useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
}

export function shiftCaptions(track: string, secs: number): void {
  const session = useProject.getState().session;
  if (!session) return;
  const { items, applied } = shiftPlan(session.view(), track, secs);
  if (!items.length) {
    useProject.setState({ notice: secs < 0 ? "The captions already start at the beginning" : "Nothing to move" });
    return;
  }
  try {
    session.moveClips(items);
    const ms = Math.round(Math.abs(applied) * 1000);
    useProject.setState({ notice: `Moved ${items.length} caption${items.length === 1 ? "" : "s"} ${ms} ms ${applied < 0 ? "earlier" : "later"}` });
  } catch (e) {
    report(e);
  }
}

const CASE_LABEL: Record<CaseMode, string> = { upper: "Captions in capitals", lower: "Captions in lower case", sentence: "Captions in sentence case" };

export function changeCaptionCase(track: string, mode: CaseMode): void {
  const session = useProject.getState().session;
  if (!session) return;
  const list = casePlan(session.view(), track, mode);
  if (!list.length) {
    useProject.setState({ notice: "The captions already look like that" });
    return;
  }
  try {
    session.setTitles(list, CASE_LABEL[mode]);
    useProject.setState({ notice: `${CASE_LABEL[mode]} (${list.length} changed)` });
  } catch (e) {
    report(e);
  }
}

/** Select the captions too fast to read, so they can be lengthened or split. */
export function selectFastCaptions(track: string): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const fast = fastCaptions(session.view(), track);
  useSelection.getState().selectMany(fast.map((c) => c.id));
  useProject.setState({
    notice: fast.length
      ? `Selected ${fast.length} caption${fast.length === 1 ? "" : "s"} faster than ${FAST_CPS} characters a second. Lengthen or split them so they can be read.`
      : `Every caption can be read at under ${FAST_CPS} characters a second`,
  });
  return fast.length;
}
