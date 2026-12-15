import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { animateTitle, bounceDrop, wiggleAt, BOUNCE_SECS } from "./title-anim";

const style = (animation: TitleStyle["animation"]): TitleStyle => ({ text: "Hello", size: 96, color: "#fff", x: 500, y: 500, backdrop: false, animation });

describe("bounce", () => {
  it("drops from above, bounces lower each time and lands", () => {
    expect(bounceDrop(0)).toBe(400);
    expect(bounceDrop(1)).toBe(0);
    const peaks = [0.55, 0.79, 0.94].map(bounceDrop);
    expect(peaks[0]).toBeGreaterThan(peaks[1]!);
    expect(peaks[1]).toBeGreaterThan(peaks[2]!);
    for (let p = 0; p <= 1; p += 0.01) expect(bounceDrop(p)).toBeGreaterThanOrEqual(0);
    expect(bounceDrop(0.4)).toBeCloseTo(0);
  });

  it("is at rest after the bounce", () => {
    const a = animateTitle(style("bounce"), undefined, BOUNCE_SECS + 0.1, 3, 5);
    expect(a.transform!.y).toBe(0);
    expect(a.opacity).toBe(1);
    expect(animateTitle(style("bounce"), undefined, 0.02, 3, 5).transform!.y).toBeGreaterThan(300);
  });
});

describe("slide and wiggle", () => {
  it("slides in from the left and out to the right", () => {
    expect(animateTitle(style("slide"), undefined, 0, 3, 5).transform!.x).toBe(-700);
    expect(animateTitle(style("slide"), undefined, 2, 2, 5).transform!.x).toBe(0);
    expect(animateTitle(style("slide"), undefined, 5, 0, 5).transform!.x).toBe(700);
  });

  it("keeps wiggling through the middle of the clip", () => {
    const turns = [1, 1.1, 1.2, 1.3].map((t) => animateTitle(style("wiggle"), undefined, t, 5 - t, 5).transform!.rotation);
    expect(new Set(turns).size).toBeGreaterThan(2);
    for (let t = 0; t < 5; t += 0.05) {
      const w = wiggleAt(t);
      expect(Math.abs(w.rotation)).toBeLessThanOrEqual(55);
      expect(w.scale).toBeGreaterThan(0.95);
    }
  });
});
