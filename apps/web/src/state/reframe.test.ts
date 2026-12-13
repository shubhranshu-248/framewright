import { describe, expect, it } from "vitest";
import { cameraPath, faceFocus, fillFit, focusOf, offsetFor, simplify } from "./reframe";

describe("smart reframe", () => {
  it("fills a vertical frame with a wide picture", () => {
    const fit = fillFit(16 / 9, 9 / 16)!;
    expect(fit.axis).toBe("x");
    expect(fit.scale).toBe(3160);
    // Picture 3.16 frames wide: it can slide 1.08 frames each way.
    expect(fit.reach).toBe(1080);
    expect(fillFit(16 / 9, 16 / 9)).toBeNull();
    const tall = fillFit(9 / 16, 16 / 9)!;
    expect(tall.axis).toBe("y");
    expect(tall.scale).toBe(3160);
  });

  it("centres the focus, within reach", () => {
    const fit = fillFit(16 / 9, 9 / 16)!;
    expect(offsetFor(0.5, fit)).toBe(0);
    // Action at three quarters across: move the picture left by a quarter of its width.
    expect(offsetFor(0.75, fit)).toBe(-790);
    expect(offsetFor(1, fit)).toBe(-1080);
    expect(offsetFor(0, fit)).toBe(1080);
    const tall = fillFit(9 / 16, 16 / 9)!;
    // Action low in the picture: move it up.
    expect(offsetFor(0.75, tall)).toBe(790);
  });

  it("finds where the weight is, leaning to the middle when flat", () => {
    const w = new Float32Array(10);
    w[8] = 10;
    expect(focusOf(w)).toBeGreaterThan(0.8);
    expect(focusOf(new Float32Array(10))).toBeCloseTo(0.5, 5);
  });

  it("holds still inside the dead zone and follows a move", () => {
    const jitter = [0.5, 0.52, 0.48, 0.51, 0.49, 0.51, 0.5, 0.49];
    expect(new Set(cameraPath(jitter).map((v) => v.toFixed(3))).size).toBe(1);
    const move = [...Array(10).fill(0.3), ...Array(20).fill(0.8)];
    const path = cameraPath(move);
    expect(path[0]).toBeCloseTo(0.3, 5);
    expect(path[path.length - 1]!).toBeGreaterThan(0.74);
    // A steady pan is followed without falling behind by more than the dead zone.
    const pan = Array.from({ length: 40 }, (_, i) => 0.2 + i * 0.015);
    cameraPath(pan).forEach((c, i) => {
      if (i > 3 && i < 36) expect(Math.abs(c - pan[i]!)).toBeLessThanOrEqual(0.05 + 1e-9);
    });
    // No overshoot, no jumps bigger than the easing allows.
    for (let i = 1; i < path.length; i++) expect(path[i]! - path[i - 1]!).toBeLessThan(0.2);
  });

  it("drops points a line already covers", () => {
    const line = Array.from({ length: 11 }, (_, i) => ({ t: i, v: i * 10 }));
    expect(simplify(line)).toEqual([line[0], line[10]]);
    const bend = [{ t: 0, v: 0 }, { t: 1, v: 0 }, { t: 2, v: 100 }, { t: 3, v: 100 }];
    expect(simplify(bend).length).toBe(4);
  });

  it("follows the faces, the closer face counting more", () => {
    // 10 samples a second over 2 s: a small face on the left, a big one on the right.
    const frames = Array.from({ length: 21 }, () => [0.1, 0.2, 0.1, 0.1, 0.6, 0.2, 0.3, 0.3]);
    const pts = faceFocus({ fps: 10, from: 0, frames }, 0, 2, "x")!;
    expect(pts).toHaveLength(8);
    // (0.01 * 0.15 + 0.09 * 0.75) / 0.1
    expect(pts[0]!.f).toBeCloseTo(0.69, 5);
    expect(faceFocus({ fps: 10, from: 0, frames }, 0, 2, "y")![0]!.f).toBeCloseTo((0.01 * 0.25 + 0.09 * 0.35) / 0.1, 5);
  });

  it("lets the action lead when faces are rare", () => {
    const frames = Array.from({ length: 21 }, (_, i) => (i < 4 ? [0.4, 0.4, 0.2, 0.2] : []));
    expect(faceFocus({ fps: 10, from: 0, frames }, 0, 2, "x")).toBeNull();
    const most = Array.from({ length: 21 }, (_, i) => (i % 5 === 0 ? [] : [0.4, 0.4, 0.2, 0.2]));
    const pts = faceFocus({ fps: 10, from: 0, frames: most }, 0, 2, "x")!;
    expect(pts.every((p) => Math.abs(p.f - 0.5) < 1e-9)).toBe(true);
  });
});
