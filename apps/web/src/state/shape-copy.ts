import { create } from "zustand";
import { IDENTITY_TRANSFORM, type ClipView, type MediaView, type ProjectView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { fillable } from "../export/versions";
import { useProject } from "./project";
import { SHAPE_NAMES, SHAPE_SIZE, shapeOf, type FrameShape } from "./shape";

/**
 * One edit, every platform: a copy of the project in another shape (9:16
 * for Shorts, Reels and TikTok; 1:1; 16:9), with each picture refitted to
 * the new frame. "follow" crops to fill and slides the window with the
 * action or the faces (smart reframe); "blur" keeps the whole picture over
 * a blurred copy of itself. Clips the editor already moved or resized
 * (picture in picture, layouts, keyframed moves) are left as they are.
 * The original project is not touched.
 */

export type ShapeFill = "follow" | "blur";

export const useShapeCopy = create<{ busy: boolean; done: number; total: number }>(() => ({ busy: false, done: 0, total: 0 }));

export interface Target {
  clip: ClipView;
  media: MediaView;
  /** A still picture (photo or freeze frame): refitted without following. */
  still: boolean;
}

/** The picture clips on the top-level video tracks a copy refits. */
export function shapeTargets(view: ProjectView): { targets: Target[]; kept: number } {
  const media = new Map(view.media.map((m) => [m.id, m]));
  const targets: Target[] = [];
  let kept = 0;
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      const m = media.get(c.media);
      if (!m || c.title || c.adjustment || m.fingerprint.startsWith("seq:")) continue;
      if (!m.still && !m.hasVideo) continue;
      if (!fillable(view, c)) {
        kept++;
        continue;
      }
      targets.push({ clip: c, media: m, still: !!m.still || !!c.freeze });
    }
  }
  return { targets, kept };
}

/** The other shapes a copy can take. */
export function otherShapes(view: Pick<ProjectView, "width" | "height">): FrameShape[] {
  const now = shapeOf(view.width, view.height);
  return (["9:16", "1:1", "16:9"] as const).filter((s) => s !== now);
}

/** Copy the open project in `shape`, refitting its pictures. Resolves to how many clips were refitted. */
export async function copyInShape(shape: FrameShape, fill: ShapeFill): Promise<number> {
  const first = useProject.getState().session;
  if (!first || useShapeCopy.getState().busy) return 0;
  const v0 = first.rootView();
  const name = `${v0.name} (${shape})`;
  const { openCopy } = await import("./projects");
  if (!(await openCopy(`Made a ${SHAPE_NAMES[shape]} copy`))) return 0;
  const session = useProject.getState().session!;
  const v = session.rootView();
  session.setSettings({ name, fpsNum: v.fpsNum, fpsDen: v.fpsDen, ...SHAPE_SIZE[shape] });
  const view = session.rootView();
  const { targets, kept } = shapeTargets(view);
  const frame = view.width / view.height;
  useShapeCopy.setState({ busy: true, done: 0, total: targets.length });
  let fitted = 0;
  const failed: string[] = [];
  try {
    if (fill === "blur") {
      const ids = targets.map((t) => t.clip.id);
      if (ids.length) fitted = session.setClipsBlurFill(ids, true, `Fit to ${SHAPE_NAMES[shape]}`);
    } else {
      const { fillFit, mediaAspect, reframe } = await import("./reframe");
      const keys: [string, TransformKey[]][] = [];
      const statics: [string, Transform][] = [];
      for (const [i, t] of targets.entries()) {
        useProject.setState({ notice: `Refitting clip ${i + 1} of ${targets.length} for ${SHAPE_NAMES[shape]}…` });
        try {
          if (t.still) {
            const fit = fillFit(await mediaAspect(t.media), frame);
            if (fit) statics.push([t.clip.id, { ...IDENTITY_TRANSFORM, scale: fit.scale }]);
          } else {
            const got = await reframe(t.clip, t.media, frame, () => {});
            if (got) keys.push([t.clip.id, got.keys]);
          }
        } catch {
          failed.push(t.media.name);
        }
        useShapeCopy.setState({ done: i + 1 });
      }
      if (keys.length) session.setManyTransformKeys(keys, `Reframe for ${SHAPE_NAMES[shape]}`);
      if (statics.length) session.setClipTransforms(statics, `Fit photos to ${SHAPE_NAMES[shape]}`);
      fitted = keys.length + statics.length;
    }
  } finally {
    useShapeCopy.setState({ busy: false });
  }
  const notes = [`Made "${name}": ${fitted} clip${fitted === 1 ? "" : "s"} refitted`];
  if (kept) notes.push(`${kept} you had moved or sized left as they were`);
  if (failed.length) notes.push(`could not read ${[...new Set(failed)].join(", ")}`);
  useProject.setState({ notice: notes.join("; ") + ". The original project is unchanged (Projects)." });
  return fitted;
}
