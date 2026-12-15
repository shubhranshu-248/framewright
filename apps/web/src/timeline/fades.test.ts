import { describe, expect, it } from "vitest";
import { fadeFromDrag, fadeReadout, knobAt, knobX, KNOB_INSET } from "./fades";

describe("fade knobs", () => {
  it("sit inside the clip, at the end of each fade", () => {
    expect(knobX("in", 100, 300, 0)).toBe(100 + KNOB_INSET);
    expect(knobX("in", 100, 300, 50)).toBe(150);
    expect(knobX("out", 100, 300, 50)).toBe(250);
    // Never past the middle.
    expect(knobX("in", 100, 300, 500)).toBeLessThan(200);
  });

  it("are found only in the top band of a wide clip", () => {
    expect(knobAt(108, 5, 100, 300, 0, 0)).toBe("in");
    expect(knobAt(292, 5, 100, 300, 0, 0)).toBe("out");
    expect(knobAt(108, 30, 100, 300, 0, 0)).toBeNull();
    expect(knobAt(200, 5, 100, 300, 0, 0)).toBeNull();
    expect(knobAt(104, 5, 100, 130, 0, 0)).toBeNull();
  });

  it("turn a drag into whole frames within the clip", () => {
    const clip = { start: 2, end: 6 };
    expect(fadeFromDrag("in", clip, 0, 3.01, 25, 24)).toBeCloseTo(1, 5);
    expect(fadeFromDrag("out", clip, 0, 5.6, 25, 24)).toBeCloseTo(0.4, 5);
    // Cannot run into the other fade.
    expect(fadeFromDrag("in", clip, 1, 9, 25, 24)).toBeCloseTo(3, 5);
    // Back at the edge: no fade.
    expect(fadeFromDrag("in", clip, 0, 2.1, 25, 24)).toBe(0);
    expect(fadeFromDrag("in", clip, 0, 1, 25, 24)).toBe(0);
  });

  it("reads out the length", () => {
    expect(fadeReadout("in", 1.04, 25)).toBe("Fade in 1:01");
    expect(fadeReadout("out", 0, 25)).toBe("No fade out");
  });
});
