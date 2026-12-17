import { create } from "zustand";
import { projectId, useProject } from "./project";
import { usePlayback } from "../player/playback-store";
import { timelineEnd } from "../player/resolve";

/**
 * A small picture of each project for the Projects list: the frame the
 * playhead was on when the project was last left (or the list was opened
 * while it was open). Kept on this device as a small JPEG.
 */

export const THUMB_WIDTH = 192;
const PREFIX = "fw.projectThumb.";

/** The picture's size: `width` wide (or less for small frames), keeping the frame's shape; tall frames are limited by height instead. */
export function thumbSize(frameW: number, frameH: number, width = THUMB_WIDTH): { width: number; height: number } {
  if (!(frameW > 0) || !(frameH > 0)) return { width, height: Math.round((width * 9) / 16) };
  const box = { w: width, h: Math.round((width * 9) / 16) };
  const scale = Math.min(box.w / frameW, box.h / frameH, 1);
  return { width: Math.max(1, Math.round(frameW * scale)), height: Math.max(1, Math.round(frameH * scale)) };
}

function read(id: string): string | null {
  try {
    return localStorage.getItem(PREFIX + id);
  } catch {
    return null;
  }
}

export const useProjectThumbs = create<{ thumbs: Record<string, string | null> }>(() => ({ thumbs: {} }));

/** A project's picture as a data URL, or null. */
export function projectThumb(id: string): string | null {
  const known = useProjectThumbs.getState().thumbs;
  if (id in known) return known[id] ?? null;
  const url = read(id);
  useProjectThumbs.setState((s) => ({ thumbs: { ...s.thumbs, [id]: url } }));
  return url;
}

export function forgetProjectThumb(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    /* nothing kept */
  }
  useProjectThumbs.setState((s) => ({ thumbs: { ...s.thumbs, [id]: null } }));
}

/** Render the open project's frame at the playhead and keep it as its picture. Never throws. */
export async function captureProjectThumb(): Promise<void> {
  try {
    const session = useProject.getState().session;
    if (!session) return;
    const id = projectId();
    const { currentTimeline, exportView } = await import("./timelines");
    const view = exportView(session, currentTimeline(session.view()));
    const end = timelineEnd(view);
    if (!(end > 0)) return;
    const t = Math.min(usePlayback.getState().t, Math.max(0, end - 1 / 30));
    const [{ exportStill }, { exportSource }] = await Promise.all([import("../export/render"), import("./media-files")]);
    const png = await exportStill(view, exportSource, t);
    const bitmap = await createImageBitmap(png);
    const size = thumbSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const url = canvas.toDataURL("image/jpeg", 0.72);
    try {
      localStorage.setItem(PREFIX + id, url);
    } catch {
      /* storage full: show it this session only */
    }
    useProjectThumbs.setState((s) => ({ thumbs: { ...s.thumbs, [id]: url } }));
  } catch {
    // Offline media or no GPU: the list shows the name alone.
  }
}

/** `captureProjectThumb`, but never holding things up longer than `ms`. */
export function captureProjectThumbSoon(ms = 2500): Promise<void> {
  return Promise.race([captureProjectThumb(), new Promise<void>((r) => setTimeout(r, ms))]);
}
