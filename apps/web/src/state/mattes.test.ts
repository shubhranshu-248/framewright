import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { frameIndex } from "../player/mattes";
import { videoLayersAt } from "../player/resolve";
import { clipSpan, covers, packName } from "./mattes";

const S = FLICKS_PER_SECOND;

describe("mattes", () => {
  it("finds the matte frame for a media time", () => {
    const idx = { fps: 25, from: 2, count: 50 };
    expect(frameIndex(idx, 2)).toBe(0);
    expect(frameIndex(idx, 2.019)).toBe(0);
    expect(frameIndex(idx, 2.021)).toBe(1);
    expect(frameIndex(idx, 3.96)).toBe(49);
    expect(frameIndex(idx, 1.9)).toBe(-1);
    expect(frameIndex(idx, 4.1)).toBe(-1);
  });

  it("covers a clip's source range with a little to spare for trims", () => {
    const c = { sourceIn: 3 * S, duration: 2 * S, speed: 2000 } as ClipView;
    expect(clipSpan(c, 60)).toEqual([2.5, 7.5]);
    const rev = { sourceIn: 1 * S, duration: 2 * S, reversed: true } as ClipView;
    expect(clipSpan(rev, 10)).toEqual([6.5, 9.5]);
    expect(covers({ fps: 30, from: 2.5, count: 151 }, 2.5, 7.5)).toBe(true);
    expect(covers({ fps: 30, from: 2.5, count: 100 }, 2.5, 7.5)).toBe(false);
    expect(covers(null, 0, 1)).toBe(false);
  });

  it("names a pack safely for OPFS", () => {
    expect(packName("ab/c:d", "people")).toBe("ab_c_d.people");
  });

  it("tells the viewer which pack a clip's frames are cut by", () => {
    const view = {
      fpsNum: 30,
      fpsDen: 1,
      media: [{ id: "m", fingerprint: "fp1", duration: 10 * S, hasVideo: true, hasAudio: false }],
      tracks: [{ id: "v", kind: "video", clips: [{ id: "c", media: "m", start: 0, duration: 5 * S, sourceIn: 0, cutout: "people" }] }],
    } as unknown as ProjectView;
    expect(videoLayersAt(view, 1)[0]!.cutout).toBe("fp1.people");
    (view.tracks[0]!.clips[0] as { cutout?: string }).cutout = undefined;
    expect(videoLayersAt(view, 1)[0]!.cutout).toBeUndefined();
  });
});
