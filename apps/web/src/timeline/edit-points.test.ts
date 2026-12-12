import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { editPoints, nextEditPoint } from "./edit-points";

const view = {
  tracks: [
    { clips: [{ start: 0, duration: 2 * S }, { start: 2 * S, duration: 3 * S }] },
    { clips: [{ start: 1 * S, duration: 1 * S }] },
    { hidden: true, clips: [{ start: 7 * S, duration: S }] },
  ],
} as unknown as ProjectView;

describe("edit points", () => {
  it("lists every cut once, skipping hidden tracks", () => {
    expect(editPoints(view)).toEqual([0, 1, 2, 5]);
  });
  it("steps to the next or previous one", () => {
    const p = editPoints(view);
    expect(nextEditPoint(p, 0, 1)).toBe(1);
    expect(nextEditPoint(p, 1.5, 1)).toBe(2);
    expect(nextEditPoint(p, 2, -1)).toBe(1);
    expect(nextEditPoint(p, 5, 1)).toBeNull();
    expect(nextEditPoint(p, 0, -1)).toBeNull();
  });
});
