import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { meterFraction, soundTracks } from "./AudioPage";

const clip = (id: string, media: string) => ({ id, media, start: 0, sourceIn: 0, duration: S, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 });
const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [
    { id: "cam", name: "cam", fingerprint: "c", duration: S, hasVideo: true, hasAudio: true },
    { id: "screen", name: "screen", fingerprint: "s", duration: S, hasVideo: true, hasAudio: false },
    { id: "music", name: "music", fingerprint: "m", duration: S, hasVideo: false, hasAudio: true },
  ],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("a", "cam")] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("b", "screen")] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("c", "music")] },
  ],
};

describe("audio mixer", () => {
  it("shows audio tracks first, then video tracks that carry sound", () => {
    expect(soundTracks(view).map((t) => t.id)).toEqual(["a1", "v1"]);
    expect(soundTracks(null)).toEqual([]);
  });
  it("maps dBFS onto the meter from -60 to +6", () => {
    expect(meterFraction(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(meterFraction(-60)).toBe(0);
    expect(meterFraction(6)).toBe(1);
    expect(meterFraction(-27)).toBeCloseTo(0.5);
    expect(meterFraction(20)).toBe(1);
  });
});
