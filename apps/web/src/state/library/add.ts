import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../../player/playback-store";
import { useProject } from "../project";
import { keepFile } from "../keep";
import { encodeWav } from "../wav";
import { freeAudioTrack } from "../voiceover";
import type { SoundEffect } from "./sfx";
import { stickerPng, type Sticker } from "./stickers";
import { cornerPlacement, qrCardSvg } from "./qr";

const RATE = 48_000;
/** Stickers land at this size (thousandths of the frame-fitting size). */
const STICKER_SCALE = 400;
const STICKER_SECONDS = 3;

/** The highest unlocked video track with nothing between `at` and `at + secs`. */
export function freeVideoTrack(view: ProjectView, at: number, secs: number): string | null {
  const s = secondsToFlicks(at);
  const e = secondsToFlicks(at + secs);
  const t = [...view.tracks].reverse().find((x) => x.kind === "video" && !x.locked && x.clips.every((c) => c.start + c.duration <= s || c.start >= e));
  return t?.id ?? null;
}

/** A name not used by any media yet: "Whoosh.wav", then "Whoosh 2.wav"... */
export function freeMediaName(view: ProjectView, base: string, ext: string): string {
  const taken = new Set(view.media.map((m) => m.name));
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.${ext}` : `${base} ${n}.${ext}`;
    if (!taken.has(name)) return name;
  }
}

/** The sound as a WAV file. */
export function effectWav(fx: SoundEffect): Blob {
  return encodeWav(fx.render(RATE), RATE);
}

async function addFile(dir: string, base: string, ext: string, blob: Blob, type: string): Promise<string> {
  const session = useProject.getState().session;
  if (!session) throw new Error("no project is open");
  const name = freeMediaName(session.view(), base, ext);
  const { file, handle } = await keepFile(dir, name, blob, type);
  const { importFiles } = await import("../import");
  const out = await importFiles([file], [handle]);
  const media = out.added[0];
  if (!media) throw new Error(out.failed[0]?.reason ?? `${name} could not be read`);
  return media;
}

/**
 * Add a sound effect to the media pool; with `place`, also onto a free
 * audio track at the playhead. Returns the new clip's id when placed.
 */
export async function addSoundEffect(fx: SoundEffect, place: boolean): Promise<string | null> {
  const media = await addFile("library", fx.name, "wav", effectWav(fx), "audio/wav");
  const session = useProject.getState().session!;
  if (!place) {
    useProject.setState({ notice: `Added ${fx.name} to the media` });
    return null;
  }
  const view = session.view();
  const m = view.media.find((x) => x.id === media)!;
  const at = usePlayback.getState().t;
  const track = freeAudioTrack(view, at, fx.secs) ?? session.addNextTrack("audio");
  const clip = session.insertClip(track, media, secondsToFlicks(at), 0, m.duration);
  useProject.setState({ notice: `Added ${fx.name} at the playhead` });
  return clip;
}

/**
 * Add a sticker (as a transparent PNG) to the media pool; with `place`, also
 * on top of the picture at the playhead for three seconds, at 40% size.
 */
export async function addSticker(sticker: Sticker, color: { name: string; hex: string }, place: boolean): Promise<string | null> {
  const png = await stickerPng(sticker.svg(color.hex));
  const media = await addFile("library", `${sticker.name} (${color.name})`, "png", png, "image/png");
  const session = useProject.getState().session!;
  if (!place) {
    useProject.setState({ notice: `Added the ${sticker.name.toLowerCase()} sticker to the media` });
    return null;
  }
  const at = usePlayback.getState().t;
  const view = session.view();
  const track = freeVideoTrack(view, at, STICKER_SECONDS) ?? session.addNextTrack("video");
  const clip = session.insertClip(track, media, secondsToFlicks(at), 0, secondsToFlicks(STICKER_SECONDS));
  const placed = session.view().tracks.flatMap((t) => t.clips).find((c) => c.id === clip);
  session.setClipTransform(clip, { ...(placed?.transform ?? { x: 0, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }), scale: STICKER_SCALE });
  useProject.setState({ notice: `Added the ${sticker.name.toLowerCase()} sticker at the playhead` });
  return clip;
}

/** How long a QR code stays on screen when placed, seconds. */
export const QR_SECONDS = 6;

/**
 * Add a QR code for `text` (a link) to the media pool; with `place`, also in
 * the bottom-right corner at the playhead for six seconds.
 */
export async function addQrCode(text: string, label: string, place: boolean): Promise<string | null> {
  const link = text.trim();
  if (!link) throw new Error("Type the link the code should open");
  const png = await stickerPng(qrCardSvg(link, label.trim()));
  const short = link.replace(/^https?:\/\//, "").slice(0, 32).replace(/[\\/:*?"<>|]+/g, "-");
  const media = await addFile("library", `QR ${short}`, "png", png, "image/png");
  const session = useProject.getState().session!;
  if (!place) {
    useProject.setState({ notice: "Added the QR code to the media" });
    return null;
  }
  const at = usePlayback.getState().t;
  const view = session.view();
  const track = freeVideoTrack(view, at, QR_SECONDS) ?? session.addNextTrack("video");
  const clip = session.insertClip(track, media, secondsToFlicks(at), 0, secondsToFlicks(QR_SECONDS));
  const placed = session.view().tracks.flatMap((t) => t.clips).find((c) => c.id === clip);
  const base = placed?.transform ?? { x: 0, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
  session.setClipTransform(clip, { ...base, ...cornerPlacement(view.width, view.height) });
  useProject.setState({ notice: "Added the QR code in the corner at the playhead; drag it in the viewer to move it" });
  return clip;
}
