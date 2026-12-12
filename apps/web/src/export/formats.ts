/** What Deliver can write. Video codecs are tried with the device's encoder before an export starts. */
export type ExportFormat = "mp4-h264" | "mp4-hevc" | "mp4-av1" | "webm-vp9" | "gif" | "webp" | "png-seq" | "wav" | "flac" | "m4a" | "mp3";

export interface FormatInfo {
  id: ExportFormat;
  label: string;
  ext: string;
  mime: string;
  container: "mp4" | "webm" | "gif" | "webp" | "zip" | "wav" | "flac" | "mp3";
  /** WebCodecs codec for the picture ("gif", "webp" and "png" are written by the app); null for sound only. */
  video: "avc" | "hevc" | "av1" | "vp9" | "gif" | "webp" | "png" | null;
  /** Audio codecs in order of preference. */
  audio: readonly ("aac" | "opus" | "pcm-s24" | "flac" | "mp3")[];
  note: string;
}

export const FORMATS: readonly FormatInfo[] = [
  { id: "mp4-h264", label: "MP4, H.264", ext: "mp4", mime: "video/mp4", container: "mp4", video: "avc", audio: ["aac", "opus"], note: "Plays everywhere; the safe choice for uploads." },
  { id: "mp4-hevc", label: "MP4, H.265 (HEVC)", ext: "mp4", mime: "video/mp4", container: "mp4", video: "hevc", audio: ["aac", "opus"], note: "About half the size of H.264 at the same quality; needs a recent device to play." },
  { id: "mp4-av1", label: "MP4, AV1", ext: "mp4", mime: "video/mp4", container: "mp4", video: "av1", audio: ["aac", "opus"], note: "Smallest files; slow to encode without an AV1 encoder in the GPU." },
  { id: "webm-vp9", label: "WebM, VP9", ext: "webm", mime: "video/webm", container: "webm", video: "vp9", audio: ["opus"], note: "Open format for the web." },
  { id: "gif", label: "Animated GIF", ext: "gif", mime: "image/gif", container: "gif", video: "gif", audio: [], note: "Silent, looping, up to 15 fps and 960 pixels on the longer side; best for a few seconds." },
  { id: "webp", label: "Animated WebP", ext: "webp", mime: "image/webp", container: "webp", video: "webp", audio: [], note: "Silent and looping like a GIF, but full colour and much smaller; up to 24 fps and 1280 pixels on the longer side." },
  { id: "png-seq", label: "PNG sequence (ZIP)", ext: "zip", mime: "application/zip", container: "zip", video: "png", audio: [], note: "Every frame as a lossless PNG with transparency where nothing covers the picture, for compositing or titles in other apps. Large: a few MB per frame." },
  { id: "wav", label: "Sound only, WAV", ext: "wav", mime: "audio/wav", container: "wav", video: null, audio: ["pcm-s24"], note: "Uncompressed 24-bit sound of the mix, for podcasts and music." },
  { id: "flac", label: "Sound only, FLAC", ext: "flac", mime: "audio/flac", container: "flac", video: null, audio: ["flac"], note: "Lossless 24-bit sound of the mix at about half the size of WAV; for archiving and music." },
  { id: "m4a", label: "Sound only, M4A (AAC)", ext: "m4a", mime: "audio/mp4", container: "mp4", video: null, audio: ["aac", "opus"], note: "Small compressed sound of the mix that plays everywhere; for podcasts and voice-overs." },
  { id: "mp3", label: "Sound only, MP3", ext: "mp3", mime: "audio/mpeg", container: "mp3", video: null, audio: ["mp3"], note: "192 kbps MP3 of the mix, for players and sites that only take MP3. Encoded with LAME (lame.sourceforge.io, LGPL), loaded only for MP3s." },
];

export function formatInfo(id: ExportFormat): FormatInfo {
  return FORMATS.find((f) => f.id === id) ?? FORMATS[0]!;
}

/** Output sizes by picture height; "project" keeps the project's frame size. */
export const SIZES = [
  { id: "project", label: "Project size", height: 0 },
  { id: "2160", label: "2160p (4K UHD)", height: 2160 },
  { id: "1440", label: "1440p", height: 1440 },
  { id: "1080", label: "1080p", height: 1080 },
  { id: "720", label: "720p", height: 720 },
  { id: "480", label: "480p", height: 480 },
] as const;

export type SizeId = (typeof SIZES)[number]["id"];

/**
 * The frame size to write: the project's, or scaled to a height with the
 * same shape. For vertical and square projects the height preset applies to
 * the shorter side, so "1080p" of a 9:16 project is 1080×1920. Both sides even.
 */
export function outputSize(project: { width: number; height: number }, size: SizeId): { width: number; height: number } {
  const preset = SIZES.find((s) => s.id === size);
  if (!preset || preset.height === 0) return { width: project.width, height: project.height };
  const short = Math.min(project.width, project.height);
  const k = preset.height / short;
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(project.width * k), height: even(project.height * k) };
}

/** A file name with the format's extension (replacing a known one the user typed). */
export function withExtension(name: string, format: ExportFormat): string {
  const base = name.replace(/\.(mp4|webm|gif|webp|zip|wav|flac|mp3|mov|m4a)$/i, "");
  return `${base}.${formatInfo(format).ext}`;
}
