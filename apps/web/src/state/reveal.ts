import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { speedOf } from "../player/resolve";
import { useBinPick } from "./bins";
import { useSource } from "./source";
import { useEditLeftTab } from "./transcript";

/**
 * Clip menu > Show in Media: the clip's file picked in the media pool and
 * open in the Source viewer with In and Out on the part the clip uses, to
 * take another piece of the same shot.
 */
export function revealRange(view: ProjectView, clipId: string): { media: string; markIn: number; markOut: number } | null {
  for (const t of view.tracks) {
    const c = t.clips.find((x) => x.id === clipId);
    if (!c) continue;
    const m = view.media.find((x) => x.id === c.media);
    if (!m || c.title || c.adjustment || m.fingerprint.startsWith("seq:")) return null;
    if (m.still) return { media: m.id, markIn: 0, markOut: flicksToSeconds(m.duration) };
    const markIn = flicksToSeconds(c.sourceIn);
    const markOut = Math.min(flicksToSeconds(m.duration), markIn + flicksToSeconds(c.duration) * speedOf(c));
    return { media: m.id, markIn, markOut };
  }
  return null;
}

export function showInMedia(view: ProjectView, clipId: string): boolean {
  const r = revealRange(view, clipId);
  if (!r) return false;
  useBinPick.getState().pick("all");
  useEditLeftTab.setState({ tab: "media" });
  useSource.getState().match(r.media, r.markIn, r.markIn, r.markOut);
  requestAnimationFrame(() => document.querySelector(`.pool__item[data-media="${CSS.escape(r.media)}"]`)?.scrollIntoView({ block: "nearest" }));
  return true;
}
