import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { neighbours, slideRange, slipRange } from "./slip";

const clip = (id: string, start: number, sourceIn: number, duration: number, extra: Partial<ClipView> = {}): ClipView =>
  ({ id, media: "m", start: start * S, sourceIn: sourceIn * S, duration: duration * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra }) as ClipView;

const viewOf = (clips: ClipView[]): ProjectView =>
  ({
    name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
    media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: true }],
    tracks: [{ id: "t", kind: "video", name: "V1", clips }],
  }) as unknown as ProjectView;

describe("slip range", () => {
  it("stops at the media's first and last frames", () => {
    const c = clip("a", 2, 10, 4);
    expect(slipRange(viewOf([c]), c)).toEqual([-10, 46]);
  });
  it("counts media at the clip's speed", () => {
    const c = clip("a", 0, 10, 4, { speed: 2000 });
    expect(slipRange(viewOf([c]), c)).toEqual([-5, 21]);
  });
  it("does not slip titles", () => {
    const c = clip("a", 0, 0, 4, { title: {} as ClipView["title"] });
    expect(slipRange(viewOf([c]), c)).toEqual([0, 0]);
  });
});

describe("slide range", () => {
  it("is limited by the neighbours and the next clip that does not touch", () => {
    const a = clip("a", 0, 0, 4);
    const b = clip("b", 4, 20, 3);
    const c = clip("c", 7, 2, 5);
    const v = viewOf([a, b, c]);
    const t = v.tracks[0]!;
    expect(neighbours(t, b)).toEqual({ prev: a, next: c });
    const [lo, hi] = slideRange(v, t, b, 0.1);
    expect(lo).toBeCloseTo(-2); // c cannot open before its media's start
    expect(hi).toBeCloseTo(4.9); // c keeps a frame
  });
  it("stops at clips it does not touch", () => {
    const a = clip("a", 0, 0, 2);
    const b = clip("b", 5, 0, 2);
    const c = clip("c", 10, 0, 2);
    const v = viewOf([a, b, c]);
    expect(slideRange(v, v.tracks[0]!, b, 0.1)).toEqual([-3, 3]);
  });
});
