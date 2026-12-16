import { flicksToSeconds, secondsToFlicks, type MarkerView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { player, usePlayback } from "../player/playback-store";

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
    .map((m) => `[${chapterTime(flicksToSeconds(m.at))}] ${m.name ? `${m.name}: ` : ""}${m.note!.trim().replace(/\s*\n\s*/g, " / ")}${m.done ? " (done)" : ""}`)
    .join("\n");
}
