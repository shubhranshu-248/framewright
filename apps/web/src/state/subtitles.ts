import { FLICKS_PER_SECOND, type SubtitleCue, type TitleStyle } from "@framewright/engine-wasm";

/** How imported subtitles look: white, outlined, centred near the bottom. */
export const SUBTITLE_STYLE: TitleStyle = {
  text: "",
  size: 54,
  color: "#ffffff",
  x: 500,
  y: 880,
  backdrop: false,
  font: "sans",
  weight: 600,
  align: "center",
  outline: 4,
  animation: "none",
};

const FLICKS_PER_MS = FLICKS_PER_SECOND / 1000;

export function isSubtitleFile(f: { name: string }): boolean {
  return /\.(srt|vtt)$/i.test(f.name);
}

/** "00:01:02,500", "01:02.500" or "1:02:03.5" to milliseconds; null if not a time. */
function timeMs(s: string): number | null {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})$/.exec(s.trim());
  if (!m) return null;
  const [, h = "0", min = "0", sec = "0", frac = "0"] = m;
  return ((Number(h) * 60 + Number(min)) * 60 + Number(sec)) * 1000 + Number(frac.padEnd(3, "0"));
}

/** Drop formatting the titles cannot show: <i>, <font …>, {\an8} and friends. */
function plain(line: string): string {
  return line
    .replace(/<[^>]*>/g, "")
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

/**
 * Read SubRip (.srt) or WebVTT (.vtt) text into timeline cues, sorted and
 * made non-overlapping (a cue that runs into the next one is cut where the
 * next starts). Cues without text or with a bad time are skipped.
 */
export function parseSubtitles(text: string): SubtitleCue[] {
  const blocks = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  const raw: { start: number; end: number; text: string }[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a = "", b = ""] = (lines[at] ?? "").split("-->");
    const start = timeMs(a);
    // WebVTT may put cue settings after the end time.
    const end = timeMs(b.trim().split(/\s+/)[0] ?? "");
    const body = lines.slice(at + 1).map(plain).filter((l) => l.length > 0).join("\n");
    if (start === null || end === null || end <= start || body.length === 0) continue;
    raw.push({ start, end, text: body });
  }
  raw.sort((x, y) => x.start - y.start);
  const cues: SubtitleCue[] = [];
  raw.forEach((c, i) => {
    const next = raw[i + 1];
    const end = next ? Math.min(c.end, next.start) : c.end;
    if (end <= c.start) return;
    cues.push({ start: c.start * FLICKS_PER_MS, duration: (end - c.start) * FLICKS_PER_MS, text: c.text });
  });
  return cues;
}
