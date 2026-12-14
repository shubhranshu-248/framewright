import { create } from "zustand";
import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { frameSecs, videoLayersAt } from "../player/resolve";
import { sourceUv } from "../player/compositor";
import { useProject } from "./project";
import { player, usePlayback } from "../player/playback-store";

/**
 * Click-to-select cutout: while a clip waits for its object to be picked,
 * the Program viewer takes one click and turns it into the point the
 * object is found from.
 */
export const usePickObject = create<{ clip: string | null }>(() => ({ clip: null }));

export function startPicking(clip: string): void {
  usePickObject.setState({ clip });
}

export function stopPicking(): void {
  usePickObject.setState({ clip: null });
}

// While picking, show the clip's whole picture: with its old cutout the
// viewer may show nothing at all to click on.
usePickObject.subscribe((s) => player()?.showUncut(s.clip));

/**
 * Where a click at (fx, fy), 0..1 of the frame, lands on `clip`'s picture at
 * timeline second `t`: its own picture's 0..1 (before moving and scaling)
 * and the media second shown. Null when the clip is not on screen there or
 * the click misses its picture.
 */
export function pickPoint(view: ProjectView, clip: string, t: number, fx: number, fy: number): { x: number; y: number; at: number } | null {
  const hit = videoLayersAt(view, t).find((h) => h.clipId === clip);
  if (!hit) return null;
  const uv = sourceUv([fx, fy], hit.transform, [view.width, view.height]);
  if (!uv) return null;
  return { x: uv[0], y: uv[1], at: frameSecs(hit) };
}

/** Use a click on the Program viewer for the clip being picked. Returns a note for the user. */
export async function pickAt(fx: number, fy: number): Promise<string> {
  const clip = usePickObject.getState().clip;
  const session = useProject.getState().session;
  if (!clip || !session) return "";
  const p = pickPoint(session.view(), clip, usePlayback.getState().t, fx, fy);
  if (!p) return "Move the playhead onto the clip and click inside its picture";
  stopPicking();
  session.setClipCutoutObject(clip, p.x, p.y, secondsToFlicks(p.at));
  const { ensureMattes } = await import("./mattes");
  void ensureMattes(clip);
  return "Following the object through the clip";
}
