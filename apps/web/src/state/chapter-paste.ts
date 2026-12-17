import { FLICKS_PER_SECOND, secondsToFlicks, type MarkerView } from "@framewright/engine-wasm";

const MS = FLICKS_PER_SECOND / 1000;
import { useProject } from "./project";

export interface PastedChapter {
  /** Seconds. */
  at: number;
  name: string;
  /** Seconds; set when the line gives an end time too ("1:05-1:20 Name"). */
  end?: number;
}

const TIME = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?`;
const LEAD = new RegExp(String.raw`^[\s\-*•·#>\d.)]*?[\[(]?(${TIME})(?:\s*[-–—]\s*(${TIME}))?[\])]?\s*[-–—:|.]*\s*(.*)$`);
const TAIL = new RegExp(String.raw`^(.*?)\s*[-–—:|(\[]*\s*(${TIME})[\])]?\s*$`);

/** "1:02:03", "02:03" or "2:03.5" as seconds. */
export function parseTime(t: string): number {
  const parts = t.replace(",", ".").split(":").map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * Chapters from pasted text: a YouTube description ("00:00 Intro"), show
 * notes ("[1:05] Setup", "Setup - 1:05") or a list of ranges ("1:05-1:20
 * Demo"). Lines without a time are skipped and counted; repeats are left out.
 */
export function parseChapters(text: string): { chapters: PastedChapter[]; skipped: number } {
  const chapters: PastedChapter[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let at: number;
    let end: number | undefined;
    let name: string;
    const lead = LEAD.exec(line);
    const tail = lead ? null : TAIL.exec(line);
    if (lead) {
      at = parseTime(lead[1]!);
      end = lead[2] ? parseTime(lead[2]) : undefined;
      name = lead[3]!.trim();
    } else if (tail && tail[1]!.trim()) {
      at = parseTime(tail[2]!);
      name = tail[1]!.trim();
    } else {
      skipped++;
      continue;
    }
    name = name.replace(/^[-–—:|.\s]+|[-–—:|\s]+$/g, "").slice(0, 200);
    const key = `${Math.round(at * 1000)}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    chapters.push({ at, name: name || `Chapter ${chapters.length + 1}`, ...(end !== undefined && end > at ? { end } : {}) });
  }
  return { chapters: chapters.sort((a, b) => a.at - b.at), skipped };
}

/** The pasted chapters that are not already markers (same time and name). */
export function newChapters(chapters: readonly PastedChapter[], markers: readonly MarkerView[]): PastedChapter[] {
  const have = new Set(markers.map((m) => `${Math.round(m.at / MS)}|${m.name.toLowerCase()}`));
  return chapters.filter((c) => !have.has(`${Math.round(secondsToFlicks(c.at) / MS)}|${c.name.toLowerCase()}`));
}

/** Add the chapters in `text` as markers, one undo step; returns how many were added. */
export function addPastedChapters(text: string): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const { chapters, skipped } = parseChapters(text);
  const fresh = newChapters(chapters, session.view().markers ?? []);
  if (fresh.length === 0) {
    useProject.setState({ notice: chapters.length ? "Those chapters are already markers" : "No times found: paste lines like \"00:00 Intro\"" });
    return 0;
  }
  session.addMarkers(
    fresh.map((c) => ({
      at: secondsToFlicks(c.at),
      name: c.name,
      ...(c.end !== undefined ? { length: secondsToFlicks(c.end) - secondsToFlicks(c.at) } : {}),
    })),
  );
  const extra = [chapters.length > fresh.length ? `${chapters.length - fresh.length} already there` : "", skipped ? `${skipped} line${skipped === 1 ? "" : "s"} without a time skipped` : ""].filter(Boolean).join(", ");
  useProject.setState({ notice: `Added ${fresh.length} marker${fresh.length === 1 ? "" : "s"}${extra ? ` (${extra})` : ""}` });
  return fresh.length;
}
