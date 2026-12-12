import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { matchFor } from "./match-frame";

const clip = (id: string, media: string, start: number, sourceIn: number, duration: number, extra: object = {}) => ({
  id, media, start: start * S, sourceIn: sourceIn * S, duration: duration * S, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra,
});
const view = {
  fpsNum: 30, fpsDen: 1, width: 1920, height: 1080,
  media: [
    { id: "m1", name: "a.mp4", fingerprint: "a", duration: 60 * S, hasVideo: true, hasAudio: true },
    { id: "m2", name: "b.mp4", fingerprint: "b", duration: 30 * S, hasVideo: true, hasAudio: true },
    { id: "m3", name: "music.m4a", fingerprint: "c", duration: 90 * S, hasVideo: false, hasAudio: true },
  ],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("c1", "m1", 0, 10, 5), clip("c2", "m2", 5, 2, 4, { speed: 500 })] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("c3", "m2", 2, 20, 2)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("c4", "m3", 0, 30, 20)] },
  ],
} as unknown as ProjectView;

describe("match frame", () => {
  it("takes the top video clip and its source range", () => {
    expect(matchFor(view, 3, null)).toEqual({ media: "m2", at: 21, markIn: 20, markOut: 22 });
    expect(matchFor(view, 1, null)).toEqual({ media: "m1", at: 11, markIn: 10, markOut: 15 });
  });
  it("prefers the selected clip and follows speed", () => {
    expect(matchFor(view, 3, "c1")?.at).toBe(13);
    expect(matchFor(view, 7, null)).toEqual({ media: "m2", at: 3, markIn: 2, markOut: 4 });
    expect(matchFor(view, 7, "c4")).toEqual({ media: "m3", at: 37, markIn: 30, markOut: 50 });
  });
  it("falls back to sound, and finds nothing past the end", () => {
    expect(matchFor(view, 12, null)?.media).toBe("m3");
    expect(matchFor(view, 25, null)).toBeNull();
  });
});
