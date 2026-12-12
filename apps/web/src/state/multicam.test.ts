import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { angleAt, anglesOf, programClips, spanOf, withCut } from "./multicam";

const clip = (id: string, media: string, start: number, sourceIn: number, duration: number) => ({
  id,
  media,
  start: start * S,
  sourceIn: sourceIn * S,
  duration: duration * S,
  opacity: 1000,
  blend: "normal" as const,
  volumeMb: 0,
  fadeIn: 0,
  fadeOut: 0,
  dissolve: 0,
});

const view = {
  fpsNum: 30,
  fpsDen: 1,
  media: [
    { id: "a", name: "cam-a.mp4", hasVideo: true, hasAudio: true },
    { id: "b", name: "cam-b.mp4", hasVideo: true, hasAudio: true },
    { id: "s", name: "song.wav", hasVideo: false, hasAudio: true },
  ],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("ca", "a", 0, 2, 10)] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("cb", "b", 1, 0, 8)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("cs", "s", 0, 0, 10)] },
  ],
} as unknown as ProjectView;
const frame = S / 30;

describe("multicam", () => {
  it("takes picture clips as angles, bottom track first", () => {
    const angles = anglesOf(view, ["cb", "cs", "ca"]);
    expect(angles.map((a) => a.name)).toEqual(["cam-a.mp4", "cam-b.mp4"]);
    expect(spanOf(angles)).toEqual([0, 10]);
  });

  it("keeps cuts in order and replaces one at the same frame", () => {
    let cuts = withCut([], { at: 4, angle: 1 }, 1 / 30);
    cuts = withCut(cuts, { at: 2, angle: 0 }, 1 / 30);
    cuts = withCut(cuts, { at: 4.01, angle: 0 }, 1 / 30);
    expect(cuts).toEqual([
      { at: 2, angle: 0 },
      { at: 4.01, angle: 0 },
    ]);
    expect(angleAt(cuts, 1)).toBe(0);
    expect(angleAt([{ at: 3, angle: 1 }], 5)).toBe(1);
  });

  it("lays the cut out from the matching moments, picture only", () => {
    const angles = anglesOf(view, ["ca", "cb"]);
    const clips = programClips(angles, [{ at: 3, angle: 1 }, { at: 5, angle: 1 }, { at: 7.5, angle: 0 }], frame);
    expect(clips.map((c) => [c.media, c.start / S, c.sourceIn / S, c.duration / S, c.silent])).toEqual([
      ["a", 0, 2, 3, true],
      ["b", 3, 2, 4.5, true],
      ["a", 7.5, 9.5, 2.5, true],
    ]);
  });

  it("leaves a gap where the chosen angle has no picture", () => {
    const angles = anglesOf(view, ["ca", "cb"]);
    const clips = programClips(angles, [{ at: 0, angle: 1 }], frame);
    expect(clips.map((c) => [c.media, c.start / S, c.duration / S])).toEqual([["b", 1, 8]]);
  });
});
