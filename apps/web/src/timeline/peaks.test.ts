import { describe, expect, it } from "vitest";
import { peakColumn } from "./draw";

describe("waveform columns", () => {
  it("lifts quiet passages and caps at the row", () => {
    expect(peakColumn(0, 0)).toEqual({ height: 0, clips: false });
    expect(peakColumn(64, 0).height).toBeCloseTo(Math.sqrt(64 / 255));
    expect(peakColumn(200, 0).clips).toBe(false);
  });
  it("marks peaks that would distort at the clip's volume", () => {
    expect(peakColumn(255, 0).clips).toBe(true);
    expect(peakColumn(255, -1).clips).toBe(false);
    // Half scale with +6 dB reaches full scale.
    expect(peakColumn(128, 6).clips).toBe(true);
    expect(peakColumn(128, 6).height).toBe(1);
    expect(peakColumn(128, 3).clips).toBe(false);
    // Muted clips never distort.
    expect(peakColumn(255, -60)).toEqual({ height: 0, clips: false });
  });
});
