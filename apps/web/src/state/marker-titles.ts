import { secondsToFlicks, flicksToSeconds, type MarkerView, type SubtitleCue, type TitleStyle } from "@framewright/engine-wasm";
import { timelineEnd } from "../player/resolve";
import { useProject } from "./project";
import { SUBTITLE_STYLE } from "./subtitles";

/** How long a chapter title stays up from a point marker, seconds. */
export const CHAPTER_TITLE_SECS = 4;

/** The two looks: a name strip at the bottom left, or big words in the middle. */
export type ChapterLook = "lower" | "card";

export function chapterStyle(look: ChapterLook): TitleStyle {
  return look === "lower"
    ? { ...SUBTITLE_STYLE, size: 60, weight: 600, align: "left", x: 80, y: 840, backdrop: true, outline: 0, animation: "slide" }
    : { ...SUBTITLE_STYLE, size: 130, weight: 800, align: "center", x: 500, y: 500, backdrop: false, outline: 0, animation: "rise" };
}

/**
 * One title per named marker: a range marker's title lasts the range, a
 * point marker's up to CHAPTER_TITLE_SECS but never into the next marker or
 * past the end. In time order, never overlapping.
 */
export function chapterCues(markers: readonly MarkerView[], end: number): SubtitleCue[] {
  const named = markers.filter((m) => m.name.trim()).sort((a, b) => a.at - b.at);
  const cues: SubtitleCue[] = [];
  named.forEach((m, i) => {
    const at = flicksToSeconds(m.at);
    if (at >= end) return;
    const next = i + 1 < named.length ? flicksToSeconds(named[i + 1]!.at) : end;
    const want = m.length ? flicksToSeconds(m.length) : CHAPTER_TITLE_SECS;
    const len = Math.min(want, next - at, end - at);
    if (len < 0.2) return;
    cues.push({ start: secondsToFlicks(at), duration: secondsToFlicks(len), text: m.name.trim() });
  });
  return cues;
}

/** Put a title at every named marker on a new "Chapter titles" track, one undo step. */
export function addMarkerTitles(look: ChapterLook): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const view = session.view();
  const cues = chapterCues(view.markers ?? [], timelineEnd(view));
  if (cues.length === 0) {
    useProject.setState({ notice: "Add named markers (M) on the timeline first: each becomes a title" });
    return 0;
  }
  try {
    session.importSubtitles("Chapter titles", cues, chapterStyle(look));
    useProject.setState({ notice: `Added ${cues.length} chapter title${cues.length === 1 ? "" : "s"} on a new track` });
    return cues.length;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}
