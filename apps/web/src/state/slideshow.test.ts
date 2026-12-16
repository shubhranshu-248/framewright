import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, ProjectSession, factoryFrom } from "@framewright/engine-wasm";
import { MUSIC_FADE, SLIDE_SECONDS, SLIDE_TRANSITION, planSlideshow, secondsPerPhoto, slideshowMusic, slideshowPhotos } from "./slideshow";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);

function project() {
  const s = ProjectSession.create(factory);
  const a = s.addStill({ name: "b 10.jpg", fingerprint: "fp-a", duration: 5 * S });
  const b = s.addStill({ name: "b 2.jpg", fingerprint: "fp-b", duration: 5 * S });
  const c = s.addStill({ name: "a.jpg", fingerprint: "fp-c", duration: 5 * S });
  const song = s.addMedia({ name: "song.mp3", fingerprint: "fp-song", duration: 30 * S, hasVideo: false, hasAudio: true });
  const clip = s.addMedia({ name: "talk.mp4", fingerprint: "fp-talk", duration: 4 * S, hasVideo: true, hasAudio: true });
  return { s, a, b, c, song, clip };
}

const base = { seconds: 3, slowZoom: true, transition: "cross" as const, music: "", fitToMusic: false };

describe("slideshow", () => {
  it("lists photos not on the timeline first, in name order, and sound-only music", () => {
    const { s, a, song } = project();
    s.appendToTimeline(a);
    expect(slideshowPhotos(s.view()).map((m) => m.name)).toEqual(["a.jpg", "b 2.jpg", "b 10.jpg"]);
    expect(slideshowMusic(s.view()).map((m) => m.id)).toEqual([song]);
  });

  it("shares a song out between the photos within the limits", () => {
    expect(secondsPerPhoto(4, 3, null)).toBe(3);
    expect(secondsPerPhoto(4, 3, 30)).toBe(7.5);
    expect(secondsPerPhoto(2, 3, 60)).toBe(SLIDE_SECONDS.max);
    expect(secondsPerPhoto(100, 3, 30)).toBe(SLIDE_SECONDS.min);
  });

  it("plans the photos after the last clip, with moves, transitions and fading music", () => {
    const { s, a, b, c, song, clip } = project();
    s.appendToTimeline(clip);
    const plan = planSlideshow(s.view(), { ...base, photos: [a, b, c, clip], music: song })!;
    expect(plan.start).toBe(4 * S);
    expect(plan.slides.map((x) => x.media)).toEqual([a, b, c]); // the video is no photo
    expect(plan.slides.every((x) => x.duration === 3 * S && x.keys.length === 2)).toBe(true);
    expect(plan.slides[0]!.transition).toBeUndefined();
    expect(plan.slides[1]!.transition).toEqual({ length: SLIDE_TRANSITION * S, kind: "cross" });
    expect(plan.music).toMatchObject({ media: song, duration: 9 * S, fadeOut: MUSIC_FADE * S });
    // The talk clip's own sound is on A1 from 0 to 4 s, so A1 is free from 4 s on.
    expect(plan.music!.track).toBe(s.view().tracks.find((t) => t.kind === "audio")?.id ?? null);

    const fit = planSlideshow(s.view(), { ...base, photos: [a, b, c], music: song, fitToMusic: true, slowZoom: false, transition: "none" })!;
    expect(fit.slides[0]!.duration).toBe(10 * S);
    expect(fit.slides.every((x) => x.keys.length === 0 && !x.transition)).toBe(true);
    expect(fit.music!.duration).toBe(30 * S);
    expect(planSlideshow(s.view(), { ...base, photos: [] })).toBeNull();
  });

  it("makes it as one undo step", () => {
    const { s, a, b, song } = project();
    const plan = planSlideshow(s.view(), { ...base, photos: [a, b], music: song })!;
    const track = s.addNextTrack("video");
    const audio = s.addNextTrack("audio");
    const ids = s.makeSlideshow(track, plan.start, plan.slides, { ...plan.music!, track: audio });
    expect(ids).toHaveLength(3);
    const v = s.view();
    const clips = v.tracks.flatMap((t) => t.clips);
    expect(clips.find((c) => c.id === ids[1])?.dissolveKind).toBe("cross");
    expect(clips.find((c) => c.id === ids[2])?.fadeOut).toBe(1.5 * S); // a quarter of a 6 s show
    expect(s.undo()).toBe("Slideshow");
    expect(s.view().tracks.flatMap((t) => t.clips)).toHaveLength(0);
  });
});
