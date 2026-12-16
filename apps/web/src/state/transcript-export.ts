import type { TranscriptLine } from "./transcript";

/**
 * The transcript as plain text, for show notes, a blog post or a
 * description: captions joined into paragraphs, a new paragraph wherever
 * the speaker pauses for PARAGRAPH_GAP seconds or more, optionally each
 * starting with its time ("[1:05]").
 */

export const PARAGRAPH_GAP = 1.5;

/** 65.9 -> "1:05", 3725 -> "1:02:05" (whole seconds, rounded down, so a link lands before the words). */
export function stamp(secs: number): string {
  const t = Math.max(0, Math.floor(secs));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export interface Paragraph {
  start: number;
  text: string;
}

/** Captions grouped into paragraphs at pauses. Empty captions are skipped. */
export function paragraphs(lines: readonly TranscriptLine[], gap = PARAGRAPH_GAP): Paragraph[] {
  const out: Paragraph[] = [];
  let end = -Infinity;
  for (const l of [...lines].sort((a, b) => a.start - b.start)) {
    const text = l.words
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    const first = l.words[0]?.start ?? l.start;
    const last = out[out.length - 1];
    if (last && first - end < gap) last.text += ` ${text}`;
    else out.push({ start: first, text });
    end = Math.max(end, l.words[l.words.length - 1]?.end ?? first);
  }
  return out;
}

/** The whole transcript as text, paragraphs separated by a blank line. */
export function transcriptText(lines: readonly TranscriptLine[], times: boolean): string {
  const ps = paragraphs(lines);
  return ps.length ? ps.map((p) => (times ? `[${stamp(p.start)}] ${p.text}` : p.text)).join("\n\n") + "\n" : "";
}

/** A .txt file name for the transcript of `project`. */
export function transcriptFileName(project: string): string {
  const safe = project.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "Untitled project";
  return `${safe} transcript.txt`;
}
