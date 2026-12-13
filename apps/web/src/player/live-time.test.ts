import { describe, expect, it } from "vitest";
import { uiTime } from "./live-time";

describe("uiTime", () => {
  it("is exact when paused and steps ten times a second while playing", () => {
    expect(uiTime({ t: 1.234, playing: false })).toBe(1.234);
    expect(uiTime({ t: 1.234, playing: true })).toBe(1.2);
    // Sixty frames of playback give at most ten distinct values per second.
    const seen = new Set(Array.from({ length: 60 }, (_, i) => uiTime({ t: 3 + i / 60, playing: true })));
    expect(seen.size).toBe(10);
  });
});
