import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { progressSegments } from "./shapes";
import { progressAt } from "./resolve";

describe("progress bar", () => {
  it("fills by time through its clip and marks chapters inside it", () => {
    const view = { markers: [{ id: "m1", at: 0, name: "Intro" }, { id: "m2", at: 6 * S, name: "Part 2" }, { id: "m3", at: 30 * S, name: "Later" }] };
    const r = progressAt(view, { start: 2 * S, duration: 8 * S }, 4);
    expect(r.progress).toBeCloseTo(0.25);
    expect(r.progressTicks).toEqual([0.5]);
    expect(progressAt(view, { start: 2 * S, duration: 8 * S }, 99).progress).toBe(1);
  });
  it("splits into chapter pieces with gaps and fills them in order", () => {
    const segs = progressSegments(0.6, [0.5], 0.02);
    expect(segs).toEqual([
      { from: 0, to: 0.49, filled: 0.49 },
      { from: 0.51, to: 1, filled: 0.6 },
    ]);
    expect(progressSegments(0.2, [], 0.02)).toEqual([{ from: 0, to: 1, filled: 0.2 }]);
    expect(progressSegments(0, [0.5], 0.02)[1]!.filled).toBe(0.51);
  });
});
