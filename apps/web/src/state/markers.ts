import { flicksToSeconds, secondsToFlicks, type MarkerView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { player, usePlayback } from "../player/playback-store";
import { markedRange, useTimelineRange } from "./timeline-range";

/** "M:SS", or "H:MM:SS" from an hour, as YouTube writes chapter times. */
export function chapterTime(secs: number): string {
  const s = Math.max(0, Math.floor(secs + 1e-6));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
}

/**
 * YouTube chapters from markers, one "00:00 Name" line each. YouTube only
 * shows chapters when the first starts at 00:00, there are at least three,
 * and each lasts 10 seconds or more; anything that breaks those rules is
 * listed so the editor can fix it before pasting.
 */
export function youtubeChapters(markers: readonly MarkerView[], endSecs: number): { text: string; problems: string[] } {
  const list = markers.map((m) => ({ at: flicksToSeconds(m.at), name: m.name.trim() || "Chapter" })).filter((m) => m.at < endSecs || endSecs === 0);
  const problems: string[] = [];
  if (list.length === 0) return { text: "", problems: ["Add markers (M) where each chapter starts."] };
  if (Math.floor(list[0]!.at) !== 0) problems.push("The first chapter must start at 00:00: put a marker at the very start.");
  if (list.length < 3) problems.push(`YouTube needs at least 3 chapters; there ${list.length === 1 ? "is 1" : `are ${list.length}`}.`);
  list.forEach((m, i) => {
    const next = i + 1 < list.length ? list[i + 1]!.at : endSecs;
    if (next - m.at < 10) problems.push(`"${m.name}" lasts under 10 seconds.`);
  });
  return { text: list.map((m) => `${chapterTime(m.at)} ${m.name}`).join("\n"), problems };
}

/** M: a marker at the playhead, named after how many there are. */
export function addMarkerAtPlayhead(): string | null {
  const session = useProject.getState().session;
  if (!session) return null;
  const n = (session.view().markers ?? []).length + 1;
  const id = session.addMarker(secondsToFlicks(usePlayback.getState().t), `Marker ${n}`);
  useProject.setState({ notice: `Added Marker ${n}` });
  return id;
}

/**
 * Shift+Alt+M: a range marker over In..Out (a scene, a part to review or
 * cut), named after how many range markers there are.
 */
export function addRangeMarkerFromInOut(): string | null {
  const session = useProject.getState().session;
  if (!session) return null;
  const range = markedRange(useTimelineRange.getState());
  if (!range) {
    useProject.setState({ notice: "Mark In and Out (I, O) first: the range marker covers what is between them" });
    return null;
  }
  const n = (session.view().markers ?? []).filter((m) => m.length).length + 1;
  const id = session.addRangeMarker(secondsToFlicks(range[0]), secondsToFlicks(range[1]), `Range ${n}`);
  useProject.setState({ notice: `Added Range ${n} (${(range[1] - range[0]).toFixed(1)} s)` });
  return id;
}

/** Where a marker ends, seconds (its start for a point marker). */
export function markerEnd(m: MarkerView): number {
  return flicksToSeconds(m.at + (m.length ?? 0));
}

/** Set the timeline In and Out to a range marker's span and go to its start. */
export function markerToInOut(m: MarkerView): void {
  if (!m.length) return;
  const from = flicksToSeconds(m.at);
  const r = useTimelineRange.getState();
  r.mark("in", from);
  r.mark("out", markerEnd(m));
  void player()?.seek(from);
  useProject.setState({ notice: `In and Out set to "${m.name || "range"}"` });
}

/** Make a marker run up to the playhead (a point marker becomes a range); at or before its start, a point again. */
export function endMarkerAtPlayhead(m: MarkerView): void {
  const session = useProject.getState().session;
  if (!session) return;
  const t = secondsToFlicks(usePlayback.getState().t);
  const length = t > m.at ? t - m.at : 0;
  session.setMarkerLength(m.id, length);
  useProject.setState({ notice: length ? `"${m.name || "Marker"}" now ends at the playhead` : `"${m.name || "Marker"}" is a point marker again` });
}

/** The times to cut at for "Split at markers": each marker, and the end of each range marker. */
export function markerCutTimes(markers: readonly MarkerView[]): number[] {
  return [...new Set(markers.flatMap((m) => (m.length ? [m.at, m.at + m.length] : [m.at])))].sort((a, b) => a - b);
}

/** Cut every clip (on unlocked tracks) at every marker, as one undo step. */
export function splitAtMarkers(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const markers = session.view().markers ?? [];
  if (markers.length === 0) {
    useProject.setState({ notice: "Add markers (M) where the cuts should go first" });
    return 0;
  }
  try {
    const cuts = session.splitAtTimes(markerCutTimes(markers));
    useProject.setState({ notice: cuts ? `Made ${cuts} cut${cuts === 1 ? "" : "s"} at the markers` : "No clip runs across a marker" });
    return cuts;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}

/** The next (dir 1) or previous (dir -1) marker time from `t`, or null. */
export function neighbourMarker(markers: readonly MarkerView[], t: number, dir: 1 | -1): number | null {
  const times = markers.map((m) => flicksToSeconds(m.at));
  const eps = 1e-3;
  if (dir > 0) return times.find((x) => x > t + eps) ?? null;
  for (let i = times.length - 1; i >= 0; i--) if (times[i]! < t - eps) return times[i]!;
  return null;
}

/** Shift+M / Ctrl+Shift+M: jump to the next or previous marker. */
export function jumpToMarker(dir: 1 | -1): void {
  const markers = useProject.getState().session?.view().markers ?? [];
  const to = neighbourMarker(markers, usePlayback.getState().t, dir);
  if (to === null) {
    useProject.setState({ notice: dir > 0 ? "No marker after the playhead" : "No marker before the playhead" });
    return;
  }
  void player()?.seek(to);
}

/** Markers that carry a review note, oldest first; `open` leaves out the ones ticked done. */
export function reviewNotes(markers: readonly MarkerView[], open = false): MarkerView[] {
  return markers.filter((m) => m.note?.trim() && (!open || !m.done));
}

/** The review notes as plain text to paste into a message: "[1:05] Intro: logo cut off (done)". */
export function reviewNotesText(markers: readonly MarkerView[]): string {
  return reviewNotes(markers)
    .map((m) => `[${chapterTime(flicksToSeconds(m.at))}${m.length ? `-${chapterTime(markerEnd(m))}` : ""}] ${m.name ? `${m.name}: ` : ""}${m.note!.trim().replace(/\s*\n\s*/g, " / ")}${m.done ? " (done)" : ""}`)
    .join("\n");
}
