import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { audioClipsFrom, slotFor } from "./audio";

const clip = { mediaId: "m", startSecs: 10, sourceInSecs: 2, durationSecs: 5 };

describe("audio scheduling", () => {
  it("places a block at its timeline time relative to the start", () => {
    // Playback starts at timeline 10 s = context 100 s; source 2 s is timeline 10 s.
    expect(slotFor(clip, 2, 1, 10, 100, 99)).toEqual({ when: 100, offset: 0, duration: 1 });
    expect(slotFor(clip, 3, 1, 10, 100, 99)).toEqual({ when: 101, offset: 0, duration: 1 });
  });
  it("trims blocks to the clip's in and out points", () => {
    const s = slotFor(clip, 1.5, 1, 10, 100, 99)!;
    expect(s.when).toBeCloseTo(100);
    expect(s.offset).toBeCloseTo(0.5);
    expect(s.duration).toBeCloseTo(0.5);
    expect(slotFor(clip, 6.5, 1, 10, 100, 99)!.duration).toBeCloseTo(0.5);
    expect(slotFor(clip, 7, 1, 10, 100, 99)).toBeNull();
  });
  it("skips the part of a block that is already in the past", () => {
    const s = slotFor(clip, 2, 1, 10, 100, 100.25)!;
    expect(s.when).toBeCloseTo(100.25);
    expect(s.offset).toBeCloseTo(0.25);
    expect(s.duration).toBeCloseTo(0.75);
  });
  it("collects clips with sound from video and audio tracks", () => {
    const view: ProjectView = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [
        { id: "v", name: "v", fingerprint: "a", duration: 9 * S, hasVideo: true, hasAudio: true },
        { id: "s", name: "s", fingerprint: "b", duration: 9 * S, hasVideo: true, hasAudio: false },
        { id: "a", name: "a", fingerprint: "c", duration: 9 * S, hasVideo: false, hasAudio: true },
      ],
      tracks: [
        { id: "t1", kind: "video", name: "V1", clips: [
          { id: "1", media: "v", start: 0, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal" },
          { id: "2", media: "s", start: 4 * S, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal" },
        ] },
        { id: "t2", kind: "audio", name: "A1", clips: [{ id: "3", media: "a", start: S, sourceIn: S, duration: 2 * S, opacity: 1000, blend: "normal" }] },
      ],
    };
    expect(audioClipsFrom(view, 0).map((c) => c.mediaId)).toEqual(["v", "a"]);
    expect(audioClipsFrom(view, 3.5).map((c) => c.mediaId)).toEqual(["v"]);
  });
});
