import { IDENTITY_TRANSFORM, type Transform } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";

/**
 * A logo over the whole video: an image on its own top track from the
 * start to the end of the timeline, small in a corner and a little
 * see-through, like a channel's watermark. It is an ordinary clip, so it
 * can be moved, sized, faded or cut like any other.
 */
export type LogoCorner = "top-right" | "top-left" | "bottom-right" | "bottom-left";

export const useLogo = create<{ corner: LogoCorner; busy: boolean }>(() => ({ corner: "top-right", busy: false }));

/**
 * The transform that puts a `picW` x `picH` picture (fitted inside the frame)
 * in `corner`, `size` of the frame's width across (or tall, for a tall
 * picture's height), `margin` from both edges.
 */
export function logoTransform(corner: LogoCorner, frameW: number, frameH: number, picW: number, picH: number, size = 0.14, margin = 0.03): Transform {
  const fit = Math.min(frameW / picW, frameH / picH);
  const fittedW = (picW * fit) / frameW;
  const fittedH = (picH * fit) / frameH;
  // A tall logo is sized by its height (as a share of the frame's width, in pixels) so it never towers.
  const tall = picH > picW;
  const scale = tall ? (size * frameW) / frameH / fittedH : size / fittedW;
  const w = fittedW * scale;
  const h = fittedH * scale;
  const mx = margin;
  const my = (margin * frameW) / frameH;
  const x = 0.5 - mx - w / 2;
  const y = 0.5 - my - h / 2;
  // x moves right and y moves up, in thousandths of the frame.
  return {
    ...IDENTITY_TRANSFORM,
    scale: Math.round(scale * 1000),
    x: Math.round((corner.endsWith("right") ? x : -x) * 1000),
    y: Math.round((corner.startsWith("top") ? y : -y) * 1000),
  };
}

function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/webp,image/svg+xml,image/jpeg";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

async function imageSize(file: File): Promise<[number, number]> {
  const bmp = await createImageBitmap(file);
  const size: [number, number] = [bmp.width, bmp.height];
  bmp.close();
  return size;
}

/** Put a logo over the whole timeline. Returns the clip, or null. */
export async function addLogo(file?: File): Promise<string | null> {
  const session = useProject.getState().session;
  if (!session || useLogo.getState().busy) return null;
  const pic = file ?? (await pickImage());
  if (!pic) return null;
  useLogo.setState({ busy: true });
  try {
    const view = session.view();
    let end = 0;
    for (const t of view.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.duration);
    if (end <= 0) throw new Error("put some clips on the timeline first");
    const [w, h] = await imageSize(pic);
    const { importFiles } = await import("./import");
    const out = await importFiles([pic]);
    const media = out.added[0];
    if (!media) throw new Error(out.failed[0]?.reason ?? "the image could not be read");
    const track = session.addTrack("video", "Logo");
    const clip = session.insertClip(track, media, 0, 0, end);
    const v = session.view();
    session.setClipTransform(clip, logoTransform(useLogo.getState().corner, v.width, v.height, w, h));
    session.setClipOpacity(clip, 850);
    useProject.setState({ notice: "Logo added over the whole video on its own track" });
    return clip;
  } catch (e) {
    useProject.setState({ notice: `Could not add the logo: ${e instanceof Error ? e.message : String(e)}` });
    return null;
  } finally {
    useLogo.setState({ busy: false });
  }
}
