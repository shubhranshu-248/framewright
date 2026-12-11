import { describe, expect, it } from "vitest";
import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { groupFits } from "./Timeline";

const S = 705_600_000;
const clip = (id: string, start: number, dur: number) =>
  ({ id, media: "m", start: start * S, sourceIn: 0, duration: dur * S, opacity: 1000, blend: "normal" }) as ClipView;

describe("moving several clips", () => {
  const a = clip("a", 0, 2);
  const b = clip("b", 2, 2);
  const c = clip("c", 10, 2);
  const view = { tracks: [{ id: "t", kind: "video", name: "V1", clips: [a, b, c] }] } as unknown as ProjectView;
  const group = [
    { clip: a, track: "t" },
    { clip: b, track: "t" },
  ];
  it("may pass over the group's own old places", () => {
    expect(groupFits(view, group, 1)).toBe(true);
  });
  it("stops at clips that stay and at zero", () => {
    expect(groupFits(view, group, 7)).toBe(false);
    expect(groupFits(view, group, 6)).toBe(true);
    expect(groupFits(view, group, -0.5)).toBe(false);
  });
});
