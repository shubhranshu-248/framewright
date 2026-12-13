import { create } from "zustand";
import { useProject } from "./project";

/** The frame shapes a project starts in. */
export type FrameShape = "16:9" | "9:16" | "1:1";

export const SHAPE_SIZE: Record<FrameShape, { width: number; height: number }> = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
};

export const SHAPE_NAMES: Record<FrameShape, string> = {
  "16:9": "Landscape 16:9",
  "9:16": "Vertical 9:16 (Shorts, Reels, TikTok)",
  "1:1": "Square 1:1",
};

/** The shape nearest a picture of `width` × `height`. */
export function shapeOf(width: number, height: number): FrameShape {
  const r = width / Math.max(1, height);
  if (r > 1.2) return "16:9";
  if (r < 0.83) return "9:16";
  return "1:1";
}

/** Size of a video as shown, after its rotation. */
export function shownSize(v: { width: number; height: number; rotation?: number }): { width: number; height: number } {
  return Math.abs(v.rotation ?? 0) % 180 === 90 ? { width: v.height, height: v.width } : { width: v.width, height: v.height };
}

/** Offered after the first video of an empty project comes in a different shape. */
export const useShapeHint = create<{ shape: FrameShape | null }>(() => ({ shape: null }));

/**
 * The first video imported into a project with nothing on its timeline:
 * when its shape differs from the project's, offer to match it.
 */
export function offerShapeFor(video: { width: number; height: number; rotation?: number }, projectWasEmpty: boolean): void {
  const view = useProject.getState().session?.rootView();
  if (!view || !projectWasEmpty || view.tracks.some((t) => t.clips.length > 0)) return;
  const s = shownSize(video);
  const shape = shapeOf(s.width, s.height);
  if (shape !== shapeOf(view.width, view.height)) useShapeHint.setState({ shape });
}

/** Change the project's frame to `shape` (one undo step). */
export function applyShape(shape: FrameShape): void {
  const session = useProject.getState().session;
  useShapeHint.setState({ shape: null });
  if (!session) return;
  const v = session.rootView();
  session.setSettings({ name: v.name, fpsNum: v.fpsNum, fpsDen: v.fpsDen, ...SHAPE_SIZE[shape] });
  useProject.setState({ notice: `The project is now ${SHAPE_NAMES[shape]}` });
}
