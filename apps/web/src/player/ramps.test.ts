import { describe, expect, it } from "vitest";
import { RAMPS, rampSpeeds } from "./ramps";

const ramp = (id: string) => RAMPS.find((r) => r.id === id)!;

describe("speed ramps", () => {
  it("start and end at the clip's speed and peak in the middle", () => {
    const s = rampSpeeds(ramp("fast-middle"), 1000);
    expect(s[0]).toBe(1000);
    expect(s.at(-1)).toBe(1000);
    expect(Math.max(...s)).toBeGreaterThan(3500);
    expect(s.length).toBe(12);
  });

  it("slow motion dips below normal and ramps ease monotonically", () => {
    expect(Math.min(...rampSpeeds(ramp("slow-middle"), 1000))).toBeLessThan(300);
    const up = rampSpeeds(ramp("speed-up"), 1000);
    for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThanOrEqual(up[i - 1]!);
    expect(up.at(-1)).toBe(4000);
  });

  it("keeps speeds inside 10% to 1000%", () => {
    expect(Math.max(...rampSpeeds(ramp("fast-middle"), 5000))).toBe(10_000);
    expect(Math.min(...rampSpeeds(ramp("slow-down"), 200))).toBe(100);
  });
});
