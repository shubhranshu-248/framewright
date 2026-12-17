import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { mediaUse, mediaUseText } from "./used-ranges";

const clip = (media: string, sourceIn: number, duration: number, more: Record<string, unknown> = {}) => ({ id: Math.random().toString(), media, start: 0, sourceIn: sourceIn * S, duration: duration * S, ...more });

describe("media use", () => {
  it("merges the parts of each file the timeline plays", () => {
    const view = {
      fpsNum: 25,
      fpsDen: 1,
      media: [
        { id: "m", duration: 10 * S },
        { id: "n", duration: 20 * S },
      ],
      tracks: [
        { id: "v1", clips: [clip("m", 0, 2), clip("m", 1, 2), clip("m", 6, 1, { speed: 2000 }), clip("n", 0, 2, { reversed: true })] },
        { id: "a1", clips: [clip("n", 5, 1, { freeze: true })] },
      ],
    } as unknown as ProjectView;
    const u = mediaUse(view);
    expect(u.get("m")!.uses).toBe(3);
    expect(u.get("m")!.ranges.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)])).toEqual([
      [0, 0.3],
      [0.6, 0.8],
    ]);
    expect(u.get("m")!.share).toBeCloseTo(0.5);
    expect(u.get("n")!.ranges.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)])).toEqual([
      [0.25, 0.252],
      [0.9, 1],
    ]);
    expect(mediaUseText(u.get("m"))).toBe("Used 3× on the timeline, 50% of it");
    expect(mediaUseText(undefined)).toBe("Not used on the timeline yet");
  });
});
