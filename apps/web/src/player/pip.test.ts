import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM } from "@framewright/engine-wasm";
import { sourceUv } from "./compositor";
import { PIP_PRESETS, cornerTransform, pipGroups, splitTransform } from "./pip";

const visible = (t: ReturnType<typeof splitTransform>, u: number, v: number) => sourceUv([u, v], t, [1920, 1080]) !== null;

describe("picture-in-picture presets", () => {
  it("puts a corner inset the same number of pixels from both edges", () => {
    const t = cornerTransform("top-right", 250, 16 / 9);
    expect(t.scale).toBe(250);
    // The inset's right edge sits 3% of the width from the frame's right edge.
    const rightPx = (0.5 + t.x / 1000 + 0.125) * 1920;
    expect(1920 - rightPx).toBeCloseTo(0.03 * 1920, 0);
    // Its top edge (y up) sits the same number of pixels from the top.
    const topPx = (0.5 - t.y / 1000 - 0.125) * 1080;
    expect(topPx).toBeCloseTo(0.03 * 1920, 0);
  });

  it("mirrors the corners", () => {
    const tr = cornerTransform("top-right", 330, 16 / 9);
    const bl = cornerTransform("bottom-left", 330, 16 / 9);
    expect(bl.x).toBe(-tr.x);
    expect(bl.y).toBe(-tr.y);
  });

  it("split screen halves show the middle of the picture in one half of the frame", () => {
    const left = splitTransform("left");
    expect(visible(left, 0.25, 0.5)).toBe(true);
    expect(visible(left, 0.75, 0.5)).toBe(false);
    expect(sourceUv([0.25, 0.5], left, [1920, 1080])![0]).toBeCloseTo(0.5);
    const bottom = splitTransform("bottom");
    expect(visible(bottom, 0.5, 0.75)).toBe(true);
    expect(visible(bottom, 0.5, 0.25)).toBe(false);
  });

  it("every preset is a valid transform with unique ids", () => {
    const ids = new Set(PIP_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(PIP_PRESETS.length);
    for (const p of PIP_PRESETS) {
      const t = p.make(9 / 16);
      expect(Object.keys(t).sort()).toEqual(Object.keys(IDENTITY_TRANSFORM).sort());
      expect(Math.abs(t.x)).toBeLessThanOrEqual(1000);
      expect(Math.abs(t.y)).toBeLessThanOrEqual(1000);
    }
    expect(pipGroups().map(([g]) => g)).toEqual(["Small (25%)", "Medium (33%)", "Large (45%)", "Split screen"]);
  });
});
