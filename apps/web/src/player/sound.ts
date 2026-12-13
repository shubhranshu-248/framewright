import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { isSequenceMedia } from "./compound";

/**
 * Which clips have a sound file of their own to analyse or detach: media
 * with audio, and not a title, adjustment, freeze or muted ("No sound")
 * clip, nor a compound clip (its sound is a mix of the clips inside, not a
 * file). One rule for detach, pauses, loudness, sync and highlights.
 */
export function hasOwnSound(view: Pick<ProjectView, "media">): (c: ClipView) => boolean {
  const ok = new Set(view.media.filter((m) => m.hasAudio && !isSequenceMedia(m)).map((m) => m.id));
  return (c) => ok.has(c.media) && !c.title && !c.adjustment && !c.freeze && !c.silent;
}
