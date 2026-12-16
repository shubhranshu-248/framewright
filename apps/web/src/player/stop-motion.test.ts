import { describe, expect, it } from "vitest";
import { steppedAt } from "./resolve";

describe("stop motion", () => {
  it("leaves a smooth clip alone", () => {
    expect(steppedAt({}, 2, 2.37)).toBe(2.37);
    expect(steppedAt({ stopFps: 0 }, 2, 2.37)).toBe(2.37);
  });
  it("holds each step from the clip's start", () => {
    expect(steppedAt({ stopFps: 8 }, 2, 2)).toBe(2);
    expect(steppedAt({ stopFps: 8 }, 2, 2.1)).toBe(2);
    expect(steppedAt({ stopFps: 8 }, 2, 2.125)).toBeCloseTo(2.125);
    expect(steppedAt({ stopFps: 8 }, 2, 2.24)).toBeCloseTo(2.125);
  });
  it("shows the same picture for every frame inside a step", () => {
    const at30 = Array.from({ length: 30 }, (_, i) => steppedAt({ stopFps: 6 }, 0, i / 30));
    expect(new Set(at30.map((x) => x.toFixed(4))).size).toBe(6);
  });
});
