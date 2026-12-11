import { FLICKS_PER_SECOND, type ProjectView } from "@framewright/engine-wasm";

export type SubtitleFormat = "srt" | "vtt";

/** Video tracks that hold titles, with how many: the choices for a subtitle file. */
export function titleTracks(view: ProjectView): { id: string; name: string; count: number }[] {
  return view.tracks
    .filter((t) => t.kind === "video")
    .map((t) => ({ id: t.id, name: t.name, count: t.clips.filter((c) => c.title).length }))
    .filter((t) => t.count > 0);
}

/** The track a subtitle file comes from by default: one named "Subtitles", else the one with most titles. */
export function defaultTitleTrack(view: ProjectView): string | null {
  const tracks = titleTracks(view);
  const named = tracks.find((t) => /subtitle|caption/i.test(t.name));
  if (named) return named.id;
  return [...tracks].sort((a, b) => b.count - a.count)[0]?.id ?? null;
}

function stamp(flicks: number, sep: "," | "."): string {
  const ms = Math.max(0, Math.round((flicks * 1000) / FLICKS_PER_SECOND));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(ms % 1000, 3)}`;
}

/**
 * The titles on `track` as a SubRip or WebVTT file. `from`/`to` (flicks)
 * limit it to an export range; times are then counted from `from` so the
 * file lines up with the exported video.
 */
export function subtitleFile(view: ProjectView, track: string, format: SubtitleFormat, from = 0, to = Infinity): string {
  const t = view.tracks.find((x) => x.id === track);
  const sep = format === "srt" ? "," : ".";
  const cues = (t?.clips ?? [])
    .filter((c) => c.title && c.title.text.trim() && c.start < to && c.start + c.duration > from)
    .sort((a, b) => a.start - b.start)
    .map((c, i) => {
      const start = Math.max(c.start, from) - from;
      const end = Math.min(c.start + c.duration, to) - from;
      const text = c.title!.text.trim().replace(/\n\s*\n/g, "\n");
      const head = format === "srt" ? `${i + 1}\n` : "";
      return `${head}${stamp(start, sep)} --> ${stamp(end, sep)}\n${text}\n`;
    });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + cues.join("\n");
}
