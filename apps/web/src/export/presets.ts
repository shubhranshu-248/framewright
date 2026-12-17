import { formatInfo, type ExportFormat, type SizeId } from "./formats";

export type Shape = "landscape" | "vertical" | "square";

/** One click settings for where the video is going. */
export interface ExportPreset {
  id: string;
  label: string;
  format: ExportFormat;
  size: SizeId;
  quality: "medium" | "high" | "very-high";
  /** Loudness target id on the Deliver page ("mixed" leaves the mix alone). */
  loudness: "mixed" | "-14" | "-16" | "-23";
  /** Frame shapes the destination expects; empty means any. */
  shapes: readonly Shape[];
  /** Longest video the destination takes on a standard account, seconds; absent when there is no practical limit. */
  maxSecs?: number;
  note: string;
}

export const PRESETS: readonly ExportPreset[] = [
  { id: "youtube-1080", label: "YouTube 1080p", format: "mp4-h264", size: "1080", quality: "high", loudness: "-14", shapes: ["landscape"], note: "H.264 1080p at -14 LUFS, what YouTube plays back at." },
  { id: "youtube-4k", label: "YouTube 4K", format: "mp4-h264", size: "2160", quality: "very-high", loudness: "-14", shapes: ["landscape"], note: "4K uploads get YouTube's better encode, even when watched at 1080p." },
  { id: "shorts", label: "Shorts, Reels, TikTok", format: "mp4-h264", size: "1080", quality: "high", loudness: "-14", shapes: ["vertical"], note: "Vertical 1080×1920, H.264, -14 LUFS." },
  { id: "instagram-feed", label: "Instagram feed", format: "mp4-h264", size: "1080", quality: "high", loudness: "-14", shapes: ["square", "vertical"], note: "Square or 4:5 at 1080 wide." },
  { id: "x", label: "X (Twitter)", format: "mp4-h264", size: "1080", quality: "high", loudness: "-14", shapes: ["landscape", "square", "vertical"], maxSecs: 140, note: "H.264 1080p. Standard accounts post up to 2 min 20 s; longer needs a paid account." },
  { id: "linkedin", label: "LinkedIn", format: "mp4-h264", size: "1080", quality: "high", loudness: "-14", shapes: ["landscape", "square", "vertical"], maxSecs: 900, note: "H.264 1080p, up to 15 minutes from a computer. Square and vertical take more of the feed." },
  { id: "podcast", label: "Podcast audio", format: "wav", size: "project", quality: "high", loudness: "-16", shapes: [], note: "24-bit WAV at -16 LUFS, ready for any podcast host." },
  { id: "master", label: "Archive master", format: "mp4-hevc", size: "project", quality: "very-high", loudness: "mixed", shapes: [], note: "Project size, HEVC at the highest quality, mix untouched." },
];

export function shapeOf(frame: { width: number; height: number }): Shape {
  if (frame.width === frame.height) return "square";
  return frame.width > frame.height ? "landscape" : "vertical";
}

/** Why the project's frame does not suit a preset, or null when it does. */
export function shapeWarning(preset: ExportPreset, frame: { width: number; height: number }): string | null {
  if (preset.shapes.length === 0 || formatInfo(preset.format).video === null) return null;
  const shape = shapeOf(frame);
  if (preset.shapes.includes(shape)) return null;
  const want = preset.shapes.join(" or ");
  return `${preset.label} expects a ${want} frame and this project is ${shape} (${frame.width}×${frame.height}). Change the frame size in Project settings, or the platform will add bars.`;
}

/** The preset a new export starts on: the platform that fits the project's frame. */
export function defaultPresetFor(frame: { width: number; height: number }): string {
  const shape = shapeOf(frame);
  return shape === "vertical" ? "shorts" : shape === "square" ? "instagram-feed" : "youtube-1080";
}

/** Why the export is too long for a preset's destination, or null when it fits. */
export function lengthWarning(preset: ExportPreset, secs: number): string | null {
  if (!preset.maxSecs || secs <= preset.maxSecs + 1e-6) return null;
  const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
  return `${preset.label} takes up to ${mmss(preset.maxSecs)} and this export is ${mmss(secs)}: set In and Out (or a range marker) to export a part`;
}
