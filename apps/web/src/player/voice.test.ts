import { describe, expect, it } from "vitest";
import { playPlan, voiceRatio } from "./voice";

describe("voice effects", () => {
  it("shift pitch by semitones and leave the others alone", () => {
    expect(voiceRatio("deep")).toBeCloseTo(2 ** (-4 / 12));
    expect(voiceRatio("robot")).toBe(1);
    expect(voiceRatio(undefined)).toBe(1);
  });
  it("keep timing whatever the pitch", () => {
    for (const [speed, keep, voice] of [[1, true, "deep"], [2, true, "high"], [0.5, false, "chipmunk"], [1.5, false, undefined]] as const) {
      const { rate, stretch } = playPlan(speed, keep, voice);
      // Stretched by `stretch`, then played at `rate`: the source moves at `speed` per timeline second.
      expect(stretch * rate).toBeCloseTo(speed);
    }
    expect(playPlan(1.5, false, undefined)).toEqual({ rate: 1.5, stretch: 1 });
    expect(playPlan(1, true, undefined)).toEqual({ rate: 1, stretch: 1 });
  });
});
