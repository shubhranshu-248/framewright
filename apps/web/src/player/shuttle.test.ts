import { describe, expect, it } from "vitest";
import { SHUTTLE_MAX, nextShuttleRate } from "./player";

describe("nextShuttleRate", () => {
  it("L plays, then doubles up to the cap", () => {
    let r = 0;
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) seen.push((r = nextShuttleRate(r, "l")));
    expect(seen).toEqual([1, 2, 4, 8, SHUTTLE_MAX, SHUTTLE_MAX]);
  });

  it("J plays backwards and doubles the other way", () => {
    expect(nextShuttleRate(0, "j")).toBe(-1);
    expect(nextShuttleRate(-1, "j")).toBe(-2);
    expect(nextShuttleRate(-8, "j")).toBe(-SHUTTLE_MAX);
  });

  it("the other direction drops back to 1x that way, and K stops", () => {
    expect(nextShuttleRate(4, "j")).toBe(-1);
    expect(nextShuttleRate(-4, "l")).toBe(1);
    expect(nextShuttleRate(4, "k")).toBe(0);
    expect(nextShuttleRate(-2, "k")).toBe(0);
  });
});
