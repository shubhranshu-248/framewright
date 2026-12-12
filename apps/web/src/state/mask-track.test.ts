import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { bestMatch, patchOf, simplifyPath, trackFrames, type Frame } from "./mask-track";
import { maskPathAt, trackedMask } from "../player/mask-path";

/** A textured grey frame with a bright 10 × 8 box whose top-left is (bx, by). */
function frame(bx: number, by: number, w = 160, h = 90): Frame {
  const luma = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) luma[y * w + x] = 60 + ((x * 7 + y * 13) % 11);
  for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 10; x++) {
    luma[y * w + x] = x === bx || y === by ? 120 : 230;
  }
  return { w, h, luma };
}

describe("mask tracking", () => {
  it("finds a patch where it moved", () => {
    const a = frame(40, 30);
    const b = frame(46, 27);
    const tpl = patchOf(a, 36, 26, 18, 16);
    expect(bestMatch(b, tpl, 18, 16, 36, 26)).toEqual({ x: 42, y: 23 });
  });

  it("follows a moving box forwards and backwards from the starting frame", () => {
    // The box moves 3 px right per frame; tracking starts in the middle.
    const frames = Array.from({ length: 21 }, (_, i) => frame(20 + i * 3, 40));
    const cx = (20 + 30 + 5) / 160;
    const cy = 44 / 90;
    const path = trackFrames(frames, 10, cx, cy, 20 / 160, 16 / 90);
    path.forEach((p, i) => {
      expect(p.x * 160).toBeCloseTo(25 + i * 3, 0);
      expect(p.y * 90).toBeCloseTo(44, 0);
    });
  });

  it("keeps only the points a straight line misses", () => {
    const pts = [0, 1, 2, 3, 4].map((t) => ({ t, x: t * 100, y: 500 }));
    pts.push({ t: 5, x: 400, y: 500 });
    expect(simplifyPath(pts).map((p) => p.t)).toEqual([0, 4, 5]);
  });

  it("moves the mask along its path between keys", () => {
    const path = [{ at: 0, x: 200, y: 500 }, { at: 4 * S, x: 600, y: 300 }];
    expect(maskPathAt(path, 2)).toEqual({ x: 400, y: 400 });
    expect(maskPathAt(path, 9)).toEqual({ x: 600, y: 300 });
    const mask = { shape: "ellipse" as const, x: 0, y: 0, width: 200, height: 200, feather: 0, invert: false };
    expect(trackedMask(mask, path, 1)).toMatchObject({ x: 300, y: 450, width: 200 });
    expect(trackedMask(mask, [], 1)).toBe(mask);
  });
});
