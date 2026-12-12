import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { loopRange } from "./loop";

const clip = (id: string, start: number, duration: number) => ({ id, media: "m", start: start * S, sourceIn: 0, duration: duration * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 });
const view = {
  name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [], media: [],
  tracks: [
    { id: "v", kind: "video", name: "V1", clips: [clip("a", 0, 4), clip("b", 6, 2)] },
    { id: "w", kind: "video", name: "V2", clips: [clip("c", 3, 2)] },
  ],
} as unknown as ProjectView;

describe("loop range", () => {
  it("covers the whole timeline when nothing is selected", () => {
    expect(loopRange(view, [])).toEqual([0, 8]);
  });
  it("spans the selected clips, across tracks", () => {
    expect(loopRange(view, ["c"])).toEqual([3, 5]);
    expect(loopRange(view, ["c", "b"])).toEqual([3, 8]);
  });
  it("has nothing to loop in an empty project", () => {
    expect(loopRange(null, [])).toBeNull();
    expect(loopRange({ ...view, tracks: [] }, [])).toBeNull();
  });
});
