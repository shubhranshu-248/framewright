import { FLICKS_PER_SECOND, flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { syncOffsets, syncText } from "../timeline/sync";

/** Clips shorter than this many frames are flagged as flash frames (slivers left over from editing). */
export const FLASH_FRAMES = 3;

export interface PreflightIssue {
  kind: "gap" | "offline" | "sync" | "off" | "notes" | "flash";
  /** Where to look, seconds on the timeline. */
  at: number;
  text: string;
}

/**
 * Black stretches between `from` and `to` (flicks): where no shown video
 * track has a clip that draws a picture (adjustment clips and switched-off
 * clips do not). Each as [start, end), at least a frame long.
 */
export function pictureGaps(view: ProjectView, from: number, to: number): [number, number][] {
  const frame = (FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum;
  const spans = view.tracks
    .filter((t) => t.kind === "video" && !t.hidden)
    .flatMap((t) => t.clips.filter((c) => !c.adjustment && !c.disabled).map((c) => [c.start, c.start + c.duration] as const))
    .sort((a, b) => a[0] - b[0]);
  if (spans.length === 0) return [];
  const gaps: [number, number][] = [];
  let at = from;
  for (const [s, e] of spans) {
    if (e <= at) continue;
    if (s >= to) break;
    if (s - at >= frame) gaps.push([at, s]);
    at = Math.max(at, e);
  }
  if (to - at >= frame) gaps.push([at, to]);
  return gaps;
}

/**
 * Things worth a look before exporting `from`..`to` (seconds): black gaps,
 * flash frames (media clips under FLASH_FRAMES frames, usually left over
 * from a trim), media whose file is not open (`linked` = fingerprints open now, `proxied`
 * = fingerprints with a ready proxy), linked clips out of sync, clips
 * switched off, and review notes not ticked done.
 */
export function preflight(view: ProjectView, from: number, to: number, linked: ReadonlySet<string>, proxied: ReadonlySet<string>): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const f0 = Math.round(from * FLICKS_PER_SECOND);
  const f1 = Math.round(to * FLICKS_PER_SECOND);
  const inRange = (s: number, e: number) => s < f1 && e > f0;
  const frame = (FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum;
  for (const [s, e] of pictureGaps(view, f0, f1)) {
    const len = flicksToSeconds(e - s);
    issues.push({ kind: "gap", at: flicksToSeconds(s), text: `Black for ${len < 1 ? `${Math.round(len * view.fpsNum / view.fpsDen)} frame${Math.round(len * view.fpsNum / view.fpsDen) === 1 ? "" : "s"}` : `${len.toFixed(1)} s`}: no picture on any shown video track` });
  }
  const seenMedia = new Set<string>();
  const offs = syncOffsets(view);
  let off = 0;
  let firstOff = Infinity;
  for (const t of view.tracks)
    for (const c of t.clips) {
      if (!inRange(c.start, c.start + c.duration)) continue;
      if (c.disabled) {
        off++;
        firstOff = Math.min(firstOff, c.start);
        continue;
      }
      const m = c.media ? view.media.find((x) => x.id === c.media) : undefined;
      if (m && c.duration < FLASH_FRAMES * frame) {
        const n = Math.max(1, Math.round(c.duration / frame));
        issues.push({ kind: "flash", at: flicksToSeconds(c.start), text: `Flash frame: a ${n}-frame sliver of "${m.name}" on ${t.name || t.id}, likely left over from a trim` });
      }
      if (m && !m.fingerprint.startsWith("seq:") && !linked.has(m.fingerprint) && !seenMedia.has(m.id)) {
        seenMedia.add(m.id);
        issues.push({
          kind: "offline",
          at: flicksToSeconds(c.start),
          text: proxied.has(m.fingerprint) ? `"${m.name}" is not open: it exports from its small proxy. Import the file again for full quality` : `"${m.name}" is offline: import the file again or the export cannot read it`,
        });
      }
      const o = offs.get(c.id);
      if (o !== undefined && t.kind === "audio") issues.push({ kind: "sync", at: flicksToSeconds(c.start), text: `Sound out of sync with its picture (${syncText(view, o)})` });
    }
  if (off > 0) issues.push({ kind: "off", at: flicksToSeconds(firstOff), text: `${off} clip${off === 1 ? " is" : "s are"} switched off and will be left out` });
  const open = (view.markers ?? []).filter((m) => m.note?.trim() && !m.done && inRange(m.at, m.at + (m.length ?? 0) + 1));
  if (open.length > 0) issues.push({ kind: "notes", at: flicksToSeconds(open[0]!.at), text: `${open.length} review note${open.length === 1 ? "" : "s"} not ticked done` });
  return issues.sort((a, b) => a.at - b.at);
}
