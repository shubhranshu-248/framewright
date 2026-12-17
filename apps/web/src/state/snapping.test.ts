import { describe, expect, it } from "vitest";
import { liveSnapTargets, storedSnapping, useSnapping } from "./snapping";

describe("snapping switch", () => {
  it("is on unless turned off on this device", () => {
    expect(storedSnapping(() => null)).toBe(true);
    expect(storedSnapping(() => "1")).toBe(true);
    expect(storedSnapping(() => "0")).toBe(false);
    expect(storedSnapping(() => { throw new Error("blocked"); })).toBe(true);
  });
  it("gives no targets while off", () => {
    useSnapping.getState().set(true);
    expect(liveSnapTargets(() => [0, 2])).toEqual([0, 2]);
    expect(useSnapping.getState().toggle()).toBe(false);
    expect(liveSnapTargets(() => [0, 2])).toEqual([]);
    expect(localStorage.getItem("fw.snap")).toBe("0");
    useSnapping.getState().set(true);
  });
});
