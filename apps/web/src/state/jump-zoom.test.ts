import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM, type ClipView } from "@framewright/engine-wasm";
import { faceCentre, jumpRuns, jumpZoomPlan, zoomAround } from "./jump-zoom";

const clip = (id: string, start: number, sourceIn: number, duration = 10, media = "m", more: Partial<ClipView> = {}): ClipView =>
  ({ id, media, start, sourceIn, duration, ...more }) as ClipView;

describe("jump cuts", () => {
  it("finds pieces of one file that follow straight on, from later in it", () => {
    const runs = jumpRuns([clip("c", 20, 40), clip("a", 0, 0), clip("b", 10, 15), clip("d", 30, 0, 10, "other"), clip("e", 45, 80)], 1);
    expect(runs.map((r) => r.map((c) => c.id))).toEqual([["a", "b", "c"]]);
  });

  it("does not join a gap, a replay of earlier footage or a dissolve", () => {
    expect(jumpRuns([clip("a", 0, 0), clip("b", 12, 15)], 1)).toEqual([]);
    expect(jumpRuns([clip("a", 0, 50), clip("b", 10, 0)], 1)).toEqual([]);
    expect(jumpRuns([clip("a", 0, 0), clip("b", 10, 15, 10, "m", { dissolve: 5 })], 1)).toEqual([]);
  });

  it("pushes in every other piece and leaves hand-made moves alone", () => {
    const moved = { transform: { ...IDENTITY_TRANSFORM, x: 100 } };
    const plan = jumpZoomPlan([clip("a", 0, 0), clip("b", 10, 15), clip("c", 20, 40), clip("d", 30, 60, 10, "m", moved)], 1);
    expect(plan.map(([id]) => id)).toEqual(["b"]);
    expect(plan[0]![1].scale).toBe(1150);
  });
});

describe("zoomAround", () => {
  it("keeps the face where it was and never shows an edge", () => {
    expect(zoomAround(1150)).toMatchObject({ scale: 1150, x: 0, y: 0 });
    // A face right of centre: move the picture left so the face stays put.
    const t = zoomAround(1200, 0.7, 0.3);
    expect(t.x).toBe(-40);
    expect(t.y).toBe(-40);
    expect(zoomAround(1100, 2, -1)).toMatchObject({ x: -50, y: -50 });
  });
});

describe("faceCentre", () => {
  const track = { fps: 2, from: 0, frames: [[0.1, 0.1, 0.1, 0.1, 0.5, 0.2, 0.2, 0.4], [], [0.6, 0.2, 0.2, 0.4], []] };
  it("averages the biggest face where faces show often enough", () => {
    const c = faceCentre(track, 0, 1.5)!;
    expect(c[0]).toBeCloseTo(0.65);
    expect(c[1]).toBeCloseTo(0.4);
    expect(faceCentre({ ...track, frames: [[], [], [0.5, 0.5, 0.1, 0.1], []] }, 0, 1.5)).toBeNull();
  });
});
