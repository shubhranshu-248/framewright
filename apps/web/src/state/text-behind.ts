import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Text behind the subject: the picture under a title is copied onto a top
 * track for the title's length, silent and with its background removed,
 * so the person stands in front of the words (one undo step).
 */

/** The video clip a title sits on: the top-most picture clip below the title's track at the title's start. */
export function pictureUnder(view: ProjectView, titleId: string): ClipView | null {
  const ti = view.tracks.findIndex((t) => t.clips.some((c) => c.id === titleId));
  if (ti < 0) return null;
  const title = view.tracks[ti]!.clips.find((c) => c.id === titleId)!;
  for (let i = ti - 1; i >= 0; i--) {
    const t = view.tracks[i]!;
    if (t.kind !== "video" || t.hidden) continue;
    const c = t.clips.find((x) => x.start <= title.start && title.start < x.start + x.duration);
    if (!c || c.title || c.adjustment) continue;
    const m = view.media.find((x) => x.id === c.media);
    if (m?.hasVideo && !m.still) return c;
  }
  return null;
}

/** Put the selected title behind the person in the picture under it. */
export async function textBehindSubject(titleId: string): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const title = view.tracks.flatMap((t) => t.clips).find((c) => c.id === titleId);
  const under = pictureUnder(view, titleId);
  if (!title || !under) {
    useProject.setState({ notice: "Put the title on a track above a video clip first" });
    return false;
  }
  try {
    const { clip } = session.cutoutCopyAbove(under.id, title.start, title.start + title.duration, "people", "Text behind subject");
    useSelection.getState().select(clip);
    useProject.setState({ notice: "Text behind subject: the picture is copied to a new top track and the person is being cut out (progress under Cutout in the Inspector); the words show again once it is ready" });
    const { listCachedModels } = await import("@framewright/ai");
    const { matteModel } = await import("../ai/models");
    const cached = new Set((await listCachedModels()).map((m) => m.id));
    if (cached.has(matteModel("people").dir)) {
      const { ensureMattes } = await import("./mattes");
      void ensureMattes(clip);
    }
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not put the text behind: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
