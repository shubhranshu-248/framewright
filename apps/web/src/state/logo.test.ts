import { describe, expect, it } from "vitest";
import { logoTransform } from "./logo";

describe("logoTransform", () => {
  it("puts a square logo in each corner at 14% of the width", () => {
    // 1:1 logo in a 16:9 frame: fitted 0.5625 of the width, so scale 0.14 / 0.5625.
    const tr = logoTransform("top-right", 1920, 1080, 500, 500);
    expect(tr.scale).toBe(249);
    expect(tr.x).toBe(400);
    expect(tr.y).toBe(322);
    const bl = logoTransform("bottom-left", 1920, 1080, 500, 500);
    expect([bl.x, bl.y]).toEqual([-400, -322]);
  });

  it("sizes a wide logo by its width and a tall one by its height", () => {
    const wide = logoTransform("top-right", 1920, 1080, 1600, 400);
    expect(wide.scale).toBe(140);
    const tall = logoTransform("top-right", 1920, 1080, 400, 800);
    // Its height is 14% of the frame's width in pixels: 0.14 * 1920 / 1080 of the frame's height.
    expect(tall.scale).toBe(249);
  });
});
