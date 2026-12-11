import { describe, expect, it } from "vitest";
import { FRAME_RATES, FRAME_SIZES, validSize } from "./ProjectSettings";

describe("project settings choices", () => {
  it("offers only sizes and rates the engine accepts", () => {
    for (const s of FRAME_SIZES) expect(validSize(s.width) && validSize(s.height)).toBe(true);
    for (const r of FRAME_RATES) expect(r.num / r.den).toBeGreaterThanOrEqual(1);
    expect(validSize(1081)).toBe(false);
    expect(validSize(8194)).toBe(false);
  });
});
