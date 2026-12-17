import type { ProjectView } from "@framewright/engine-wasm";

export interface MediaUse {
  /** Clips on the timeline that play this media. */
  uses: number;
  /** The parts of the media they play, as fractions 0..1 of its length, merged and in order. */
  ranges: [number, number][];
  /** How much of the media is used, 0..1. */
  share: number;
}

/**
 * Which parts of each media file the timeline uses (like the marks editors
 * draw under a used clip in the browser). Speed scales the source length; a
 * reversed clip counts from the media's end; a held frame uses one frame.
 * Speed ramps are taken at the clip's base speed, so this is a guide.
 */
export function mediaUse(view: ProjectView): Map<string, MediaUse> {
  const length = new Map(view.media.map((m) => [m.id, m.duration] as const));
  const frame = (705_600_000 * view.fpsDen) / view.fpsNum;
  const spans = new Map<string, [number, number][]>();
  for (const t of view.tracks)
    for (const c of t.clips) {
      const total = c.media ? length.get(c.media) : undefined;
      if (!total || total <= 0) continue;
      const len = c.freeze ? frame : (c.duration * (c.speed ?? 1000)) / 1000;
      let a = c.sourceIn;
      let b = c.sourceIn + len;
      if (c.reversed) [a, b] = [total - b, total - a];
      const list = spans.get(c.media) ?? [];
      list.push([Math.max(0, a / total), Math.min(1, b / total)]);
      spans.set(c.media, list);
    }
  const out = new Map<string, MediaUse>();
  for (const [id, list] of spans) {
    const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    const ranges: [number, number][] = [];
    for (const [a, b] of sorted) {
      const last = ranges[ranges.length - 1];
      if (last && a <= last[1] + 1e-9) last[1] = Math.max(last[1], b);
      else ranges.push([a, b]);
    }
    out.set(id, { uses: list.length, ranges, share: ranges.reduce((s, [a, b]) => s + b - a, 0) });
  }
  return out;
}

/** The tooltip line for a media item's use. */
export function mediaUseText(u: MediaUse | undefined): string {
  if (!u) return "Not used on the timeline yet";
  const pct = Math.round(u.share * 100);
  return `Used ${u.uses}× on the timeline, ${pct === 0 && u.share > 0 ? "under 1" : pct}% of it`;
}
