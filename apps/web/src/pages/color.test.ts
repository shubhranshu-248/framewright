import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { clipUnderPlayhead, gradableClips, toolsInUse } from "./ColorPage";
import { NEUTRAL_GRADE, STRAIGHT_CURVES, type ClipView } from "@framewright/engine-wasm";

const clip = (id: string, start: number, duration: number, title = false) => ({
  id, media: title ? "" : "m", start: start * S, sourceIn: 0, duration: duration * S, opacity: 1000, blend: "normal" as const,
  volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, title: title ? { text: "T", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false } : null,
});
const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("a", 0, 4), clip("b", 4, 4)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("x", 0, 8)] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("c", 2, 1), clip("t", 5, 1, true)] },
  ],
};

describe("color page clip picking", () => {
  it("grades the top video clip under the playhead, skipping titles", () => {
    expect(clipUnderPlayhead(view, 1)?.id).toBe("a");
    expect(clipUnderPlayhead(view, 2.5)?.id).toBe("c");
    expect(clipUnderPlayhead(view, 5.5)?.id).toBe("b");
    expect(clipUnderPlayhead(view, 9)).toBeNull();
  });
  it("lists video clips in time order without titles or audio", () => {
    expect(gradableClips(view).map((c) => c.clip.id)).toEqual(["a", "c", "b"]);
  });
});

describe("grading tools in use", () => {
  const base = clip("a", 0, 4) as unknown as ClipView;
  it("marks nothing on an untouched clip", () => {
    expect([...toolsInUse(base)]).toEqual([]);
    expect([...toolsInUse({ ...base, grade: { ...NEUTRAL_GRADE }, curves: { ...STRAIGHT_CURVES } })]).toEqual([]);
  });
  it("marks each tool that changes the clip", () => {
    const used = toolsInUse({
      ...base,
      grade: { ...NEUTRAL_GRADE, exposure: 500 },
      curves: { ...STRAIGHT_CURVES, red: [[0, 0], [500, 600], [1000, 1000]] },
      lut: "l1",
      lumaKey: { low: 0, high: 100, softness: 10 } as ClipView["lumaKey"],
      effects: { blur: 0, sharpen: 0, vignette: 300, glow: 0, grain: 0 },
    });
    expect([...used].sort()).toEqual(["curves", "effects", "keys", "lut", "primaries"]);
  });
});
