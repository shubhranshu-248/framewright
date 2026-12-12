import { describe, expect, it } from "vitest";
import { closedUp, magneticSlot } from "./magnetic";

describe("magnetic timeline", () => {
  it("snaps a drop out of the clip it lands in", () => {
    const clips = [{ start: 0, end: 2 }, { start: 2, end: 6 }];
    expect(magneticSlot(clips, 3)).toBe(2);
    expect(magneticSlot(clips, 5)).toBe(6);
    expect(magneticSlot(clips, 9)).toBe(9);
    expect(magneticSlot(clips, -2)).toBe(0);
  });
  it("closes the place a clip leaves", () => {
    const a = { id: "a", start: 0, end: 2 };
    const b = { id: "b", start: 2, end: 5 };
    const c = { id: "c", start: 7, end: 8 };
    expect(closedUp([a, b, c], a)).toEqual([{ start: 0, end: 3 }, { start: 5, end: 6 }]);
    expect(closedUp([a, b, c], null)).toHaveLength(3);
  });
});
