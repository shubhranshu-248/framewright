import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { markerRects } from "./title";
import { animateTitle, MARKER_DELAY, MARKER_SECS } from "./title-anim";

describe("highlighter", () => {
  it("sweeps the lines one after another, left to right", () => {
    const widths = [400, 200];
    expect(markerRects(widths, 0, 500, 100, 120, 100, "center")).toEqual([]);
    const half = markerRects(widths, 0.5, 500, 100, 120, 100, "center");
    expect(half).toHaveLength(1);
    expect(half[0]!.x).toBeCloseTo(500 - 200 - 12);
    const all = markerRects(widths, 1, 500, 100, 120, 100, "center");
    expect(all).toHaveLength(2);
    expect(all[0]!.w).toBeCloseTo(424);
    expect(all[1]!.w).toBeCloseTo(224);
    expect(all[1]!.y).toBeGreaterThan(all[0]!.y);
    expect(markerRects([300], 1, 80, 100, 120, 100, "left")[0]!.x).toBeCloseTo(68);
  });

  it("starts just after the title and stays once drawn", () => {
    const style: TitleStyle = { text: "Big news", size: 96, color: "#fff", x: 500, y: 500, backdrop: false, animation: "marker" };
    expect(animateTitle(style, undefined, 0.05, 4, 5).style.markerAt).toBe(0);
    const mid = animateTitle(style, undefined, MARKER_DELAY + MARKER_SECS / 2, 4, 5).style.markerAt!;
    expect(mid).toBeCloseTo(0.5);
    expect(animateTitle(style, undefined, 3, 2, 5).style.markerAt).toBe(1);
  });
});
