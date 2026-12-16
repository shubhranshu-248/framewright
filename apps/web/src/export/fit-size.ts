/**
 * Fit an export into a file size (Discord, email, WhatsApp): the video
 * bitrate that leaves room for the sound and the container, at a constant
 * rate so the size comes out as promised.
 */

/** Share of the file kept back for the container and the encoder's overshoot. */
export const SIZE_MARGIN = 0.06;
/** Below this the picture falls apart; say so instead. */
export const MIN_VIDEO_BPS = 150_000;
export const MB = 1_000_000;

export const SIZE_TARGETS: readonly { mb: number; label: string }[] = [
  { mb: 8, label: "8 MB (old Discord limit)" },
  { mb: 10, label: "10 MB (Discord)" },
  { mb: 16, label: "16 MB (WhatsApp)" },
  { mb: 25, label: "25 MB (email)" },
  { mb: 50, label: "50 MB" },
  { mb: 100, label: "100 MB" },
];

/** Video bits per second so `seconds` of video plus sound at `audioBps` fit in `bytes`; null when even the floor would not fit. */
export function fitBitrate(bytes: number, seconds: number, audioBps: number): number | null {
  if (!(bytes > 0) || !(seconds > 0)) return null;
  const total = (bytes * 8 * (1 - SIZE_MARGIN)) / seconds;
  const video = Math.floor(total - audioBps);
  return video >= MIN_VIDEO_BPS ? video : null;
}

/** The longest part (seconds) that fits `bytes` at the lowest usable picture rate. */
export function longestFit(bytes: number, audioBps: number): number {
  return (bytes * 8 * (1 - SIZE_MARGIN)) / (MIN_VIDEO_BPS + audioBps);
}

/** Sound bitrate the export uses for a codec (AAC 192 kb/s, Opus 160 kb/s). */
export function audioBitrate(codec: "aac" | "opus"): number {
  return codec === "opus" ? 160_000 : 192_000;
}
