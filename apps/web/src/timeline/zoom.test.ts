import { describe, expect, it } from "vitest";
import { MAX_PX_PER_SEC, MIN_PX_PER_SEC } from "./layout";
import { ZOOM_STEPS, fitSpan, pxPerSecOf, sliderOf, zoomAnchor, zoomTo } from "./zoom";

describe("timeline zoom", () => {
  it("maps the slider evenly in log scale over the zoom range", () => {
    expect(pxPerSecOf(0)).toBeCloseTo(MIN_PX_PER_SEC);
    expect(pxPerSecOf(ZOOM_STEPS)).toBeCloseTo(MAX_PX_PER_SEC);
    expect(sliderOf(pxPerSecOf(400))).toBe(400);
    expect(sliderOf(1)).toBe(0);
    expect(sliderOf(1e6)).toBe(ZOOM_STEPS);
  });
  it("keeps the playhead still when it is in view, else the middle", () => {
    const vp = { pxPerSec: 10, scroll: 0 };
    expect(zoomAnchor(vp, 30, 1000)).toBe(300);
    expect(zoomAnchor(vp, 300, 1000)).toBe(500);
    const z = zoomTo(vp, 20, 300);
    expect(z.pxPerSec).toBe(20);
    expect(z.scroll + 300 / 20).toBeCloseTo(30);
  });
  it("fits a stretch of time into view with room either side", () => {
    const v = fitSpan(10, 20, 1100)!;
    expect(v.pxPerSec).toBeCloseTo(100);
    expect((10 - v.scroll) * v.pxPerSec).toBeCloseTo(50);
    expect((20 - v.scroll) * v.pxPerSec).toBeCloseTo(1050);
    expect(fitSpan(5, 5, 1000)).toBeNull();
    expect(fitSpan(0, 5, 0)).toBeNull();
  });
});
