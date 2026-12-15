import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { mediaOf } from "../player/media-index";
import { useProject } from "./project";

/** Video clips a title can follow: ones with a mask that overlap the title in time, tracked ones first. */
export function followChoices(view: ProjectView, titleId: string): { id: string; label: string; tracked: boolean }[] {
  const all = view.tracks.flatMap((t) => t.clips.map((c) => ({ c, track: t })));
  const title = all.find((x) => x.c.id === titleId)?.c;
  if (!title) return [];
  const a0 = flicksToSeconds(title.start);
  const a1 = a0 + flicksToSeconds(title.duration);
  return all
    .filter(({ c, track }) => track.kind === "video" && c.id !== titleId && !c.title && !c.adjustment && c.mask)
    .filter(({ c }) => {
      const b0 = flicksToSeconds(c.start);
      return b0 < a1 && a0 < b0 + flicksToSeconds(c.duration);
    })
    .map(({ c, track }) => {
      const tracked = !!c.maskPath?.length;
      const name = mediaOf(view, c.media)?.name ?? "clip";
      return { id: c.id, label: `${track.name}: ${name}${tracked ? "" : " (mask not tracked yet)"}`, tracked };
    })
    .sort((x, y) => Number(y.tracked) - Number(x.tracked));
}

/** Make title `clip` follow `target`'s mask ("" to stop). */
export function setFollow(clip: string, target: string): void {
  try {
    useProject.getState().session?.setClipFollow(clip, target);
    if (target) useProject.setState({ notice: "The title now moves with the tracked object. Track the mask on that clip if it does not move yet." });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}
