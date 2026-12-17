/**
 * Still pictures (photos, logos, screenshots). The engine treats them as
 * one-frame media whose clips hold that frame for any length. The decoder,
 * scopes and export all read video, so a picture is turned into a short
 * video once per session, in memory, the first time something needs it.
 * The original picture stays the file the project links to.
 */

const IMAGE_NAME = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

/** How long a still's clip is when first placed, seconds, unless changed in Project settings. */
export const STILL_SECONDS = 5;

/** Lengths offered for new photos, seconds. */
export const STILL_CHOICES = [2, 3, 4, 5, 6, 8, 10] as const;

const STILL_KEY = "fw.stillSecs";

/** How long newly imported pictures last on the timeline (this browser's choice, else STILL_SECONDS). */
export function stillSeconds(): number {
  try {
    const v = Number(localStorage.getItem(STILL_KEY));
    return (STILL_CHOICES as readonly number[]).includes(v) ? v : STILL_SECONDS;
  } catch {
    return STILL_SECONDS;
  }
}

export function setStillSeconds(secs: number): void {
  try {
    localStorage.setItem(STILL_KEY, String(secs));
  } catch {
    // Private mode: the default stays.
  }
}

/** Largest picture kept: bigger ones are scaled down to fit 4K UHD. */
const MAX_W = 3840;
const MAX_H = 2160;

export function isImageFile(f: { name: string; type: string }): boolean {
  return f.type.startsWith("image/") || IMAGE_NAME.test(f.name);
}

/** The encoded size for a picture: fits 3840×2160 without upscaling, even numbers for the encoder. */
export function stillSize(width: number, height: number): [number, number] {
  const k = Math.min(1, MAX_W / width, MAX_H / height);
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return [even(width), even(height)];
}

/** Read a picture's size, or fail with a plain message. */
export async function probeStill(file: Blob, name: string): Promise<{ width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    throw new Error(`${name} is not a picture Framewright can read`, { cause: e });
  }
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** A small JPEG of the picture for the media pool. */
export async function stillThumbnail(file: Blob, height: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const w = Math.max(2, Math.round((bitmap.width / bitmap.height) * height));
  const canvas = new OffscreenCanvas(w, height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
}

const videos = new WeakMap<Blob, Promise<Blob>>();

/** The picture as a one-second video (two key frames), made once per file. */
export function stillVideo(file: Blob): Promise<Blob> {
  let v = videos.get(file);
  if (!v) {
    v = encodeStill(file);
    videos.set(file, v);
    v.catch(() => videos.delete(file));
  }
  return v;
}

async function encodeStill(file: Blob): Promise<Blob> {
  // The muxer loads with the first picture, not with the app.
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, canEncodeVideo } = await import("mediabunny");
  const bitmap = await createImageBitmap(file);
  const [width, height] = stillSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  // Transparent areas show as black, as they would over an empty track.
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const codec = (await canEncodeVideo("avc", { width, height })) ? "avc" : (await canEncodeVideo("vp9", { width, height })) ? "vp9" : null;
  if (!codec) throw new Error("this browser cannot encode video, so pictures cannot be used");
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const source = new CanvasSource(canvas as unknown as HTMLCanvasElement, { codec, bitrate: QUALITY_VERY_HIGH, keyFrameInterval: 0.5 });
  output.addVideoTrack(source, { frameRate: 2 });
  await output.start();
  await source.add(0, 0.5);
  await source.add(0.5, 0.5);
  await output.finalize();
  return new Blob([target.buffer!], { type: "video/mp4" });
}
