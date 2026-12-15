import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { followOffset } from "./resolve";
import { followChoices } from "../state/follow";

const target = {
  id: "v",
  media: "m",
  start: 0,
  sourceIn: 0,
  duration: 10 * S,
  speed: 1000,
  mask: { shape: "ellipse", x: 500, y: 500, width: 200, height: 200, feather: 0, invert: false },
  maskPath: [
    { at: 0, x: 300, y: 500 },
    { at: 10 * S, x: 700, y: 400 },
  ],
  transform: { x: 0, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 },
} as unknown as ClipView;
const title = { id: "t", media: "", start: 5 * S, sourceIn: 0, duration: 5 * S, title: { text: "Hi" }, follow: "v" } as unknown as ClipView;
const view = {
  media: [{ id: "m", name: "run.mp4", duration: 10 * S }],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [target] },
    { id: "v2", kind: "video", name: "V2", clips: [title] },
  ],
} as unknown as ProjectView;

describe("titles that follow a tracked object", () => {
  it("move by the mask's movement since the title began", () => {
    expect(followOffset(view, title, 5)).toEqual({ x: 0, y: -0 });
    const o = followOffset(view, title, 7.5)!;
    expect(o.x).toBeCloseTo(100, 0);
    // The mask goes up the picture (y down), so the title moves up (y up).
    expect(o.y).toBeCloseTo(25, 0);
  });
  it("stay put without a target", () => {
    expect(followOffset(view, { ...title, follow: undefined }, 7)).toBeNull();
  });
  it("lists masked clips under the title", () => {
    expect(followChoices(view, "t")).toEqual([{ id: "v", label: "V1: run.mp4", tracked: true }]);
  });
});
