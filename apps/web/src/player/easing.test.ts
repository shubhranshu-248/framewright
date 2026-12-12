import { describe, expect, it } from "vitest";
import { KEY_EASES, type ClipView } from "@framewright/engine-wasm";
import { eased, EASE_LABELS } from "./easing";
import { levelAt, transformAt } from "./keyframes";
import { gainOfKeys } from "./audio";
import { easedSegment, valueAt } from "../pages/motion/curve-math";

const S = 705_600_000;

describe("keyframe easing", () => {
  it("starts at 0, ends at 1 and has a label for every easing", () => {
    for (const e of KEY_EASES) {
      expect(eased(e, 0)).toBeCloseTo(0, 6);
      expect(eased(e, 1)).toBeCloseTo(1, 6);
      expect(EASE_LABELS[e]).toBeTruthy();
    }
    expect(eased(undefined, 0.3)).toBe(0.3);
  });
  it("shapes the middle of the move", () => {
    expect(eased("in", 0.5)).toBeLessThan(0.5);
    expect(eased("out", 0.5)).toBeGreaterThan(0.5);
    expect(eased("in-out", 0.5)).toBeCloseTo(0.5, 6);
    expect(eased("in-out", 0.25)).toBeLessThan(0.25);
    expect(eased("hold", 0.99)).toBe(0);
    expect(Math.max(...[0.6, 0.7, 0.8, 0.9].map((f) => eased("back", f)))).toBeGreaterThan(1);
    // A bounce touches the target before it settles.
    expect(eased("bounce", 1 / 2.75)).toBeCloseTo(1, 6);
  });
  it("eases transforms, and stops levels at the next key", () => {
    const tf = (x: number) => ({ x, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 });
    const keys = [
      { at: 0, transform: tf(0), ease: "in" as const },
      { at: 2 * S, transform: tf(100), ease: "back" as const },
      { at: 4 * S, transform: tf(200) },
    ];
    expect(transformAt(keys, 1)!.x).toBe(13);
    expect(transformAt(keys, 3.6)!.x).toBeGreaterThan(200);
    const levels = [
      { at: 0, value: 0, ease: "back" as const },
      { at: 2 * S, value: 1000 },
    ];
    expect(Math.max(...[1.2, 1.4, 1.6, 1.8].map((t) => levelAt(levels, t)!))).toBe(1000);
    expect(levelAt([{ at: 0, value: 0, ease: "hold" }, { at: 2 * S, value: 1000 }], 1.9)).toBe(0);
  });
  it("eases volume in decibels", () => {
    const keys = [
      { t: 0, mb: -6000, ease: "hold" as const },
      { t: 1, mb: 0 },
    ];
    expect(gainOfKeys(keys, 0.9)).toBe(0);
    expect(gainOfKeys(keys, 1)).toBe(1);
  });
  it("draws holds as corners and other easings as samples", () => {
    expect(easedSegment({ t: 0, value: 0, ease: "hold" }, { t: 1, value: 5 }, 8, false)).toEqual([
      [0, 0],
      [1, 0],
      [1, 5],
    ]);
    expect(easedSegment({ t: 0, value: 0, ease: "linear" }, { t: 1, value: 5 }, 8, false)).toHaveLength(2);
    const back = easedSegment({ t: 0, value: 0, ease: "back" }, { t: 1, value: 10 }, 10, true);
    expect(back).toHaveLength(11);
    expect(Math.max(...back.map(([, v]) => v))).toBeGreaterThan(10);
    expect(Math.max(...easedSegment({ t: 0, value: 0, ease: "back" }, { t: 1, value: 10 }, 10, false).map(([, v]) => v))).toBe(10);
  });
  it("reads eased values for the curve editor", () => {
    const clip = { opacityKeys: [{ at: 0, value: 0, ease: "out" }, { at: S, value: 1000 }] } as unknown as ClipView;
    expect(valueAt(clip, "opacity", S / 2)).toBeCloseTo(875, 6);
  });
});
