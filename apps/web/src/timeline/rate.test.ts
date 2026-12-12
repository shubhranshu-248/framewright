import { describe, expect, it } from "vitest";
import { rateFor, stretchLimits, SPEED_MAX, SPEED_MIN } from "./rate";

describe("rate stretch", () => {
  it("fits the same footage into the new length", () => {
    expect(rateFor(4, 2)).toBe(2000);
    expect(rateFor(4, 8)).toBe(500);
    expect(rateFor(3, 3)).toBe(1000);
  });

  it("keeps to the engine's speed limits", () => {
    expect(rateFor(4, 0.01)).toBe(SPEED_MAX);
    expect(rateFor(4, 1000)).toBe(SPEED_MIN);
    expect(rateFor(4, 0)).toBe(SPEED_MAX);
    expect(stretchLimits(4)).toEqual([0.4, 40]);
  });
});
