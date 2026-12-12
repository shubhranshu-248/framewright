import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { neighbours, splitLimits, splitOffset } from "./split-edit";

const clip = (id: string, start: number, sourceIn: number, duration: number, extra: Partial<ClipView> = {}): ClipView =>
  ({ id, media: "m", start: start * S, sourceIn: sourceIn * S, duration: duration * S, ...extra }) as ClipView;

const viewWith = (clips: ClipView[], hasAudio = true): ProjectView =>
  ({
    name: "p",
    fpsNum: 30,
    fpsDen: 1,
    width: 1920,
    height: 1080,
    sampleRate: 48000,
    media: [{ id: "m", name: "a.mp4", duration: 20 * S, hasVideo: true, hasAudio, still: false }],
    tracks: [{ id: "v1", kind: "video", name: "V1", clips }],
  }) as unknown as ProjectView;

describe("J and L cuts", () => {
  it("limits each cut by the media either side and the clips' lengths", () => {
    const a = clip("a", 0, 2, 4);
    const b = clip("b", 4, 6, 4);
    const v = viewWith([a, b]);
    const lim = splitLimits(v, a, b);
    expect(lim.l).toBeCloseTo(4, 3); // right clip is 4 s; media would allow 14 s
    expect(lim.j).toBeCloseTo(4, 3); // left clip is 4 s; media before b allows 6 s
    const tight = clip("c", 4, 1, 4);
    expect(splitLimits(viewWith([a, tight]), a, tight).j).toBeCloseTo(1);
  });

  it("refuses clips without sound, apart, sped up, or already detached", () => {
    const a = clip("a", 0, 2, 4);
    const b = clip("b", 4, 6, 4);
    expect(splitLimits(viewWith([a, b], false), a, b)).toEqual({ j: 0, l: 0 });
    const gap = clip("g", 5, 6, 4);
    expect(splitLimits(viewWith([a, gap]), a, gap)).toEqual({ j: 0, l: 0 });
    const fast = clip("f", 4, 6, 4, { speed: 2000 });
    expect(splitLimits(viewWith([a, fast]), a, fast)).toEqual({ j: 0, l: 0 });
    const quiet = clip("q", 4, 6, 4, { silent: true });
    expect(splitLimits(viewWith([a, quiet]), a, quiet)).toEqual({ j: 0, l: 0 });
  });

  it("finds neighbours and signs the offset", () => {
    const a = clip("a", 0, 2, 4);
    const b = clip("b", 4, 6, 4);
    const v = viewWith([a, b]);
    expect(neighbours(v, a)).toEqual({ before: null, after: b });
    expect(neighbours(v, b)).toEqual({ before: a, after: null });
    expect(splitOffset("l", 1)).toBe(S);
    expect(splitOffset("j", 0.5)).toBe(-S / 2);
  });
});
