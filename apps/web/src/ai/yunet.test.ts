import { describe, expect, it } from "vitest";
import { decodeYunet, iou, nms, toInput } from "./yunet";
import { facesAt } from "../player/faces";
import { facesCover, mostFaces } from "../state/faces";

/** Empty YuNet outputs for a 64 px input, with one confident cell at stride 8. */
function outputs(size = 64) {
  const out: Record<string, { data: Float32Array }> = {};
  for (const s of [8, 16, 32]) {
    const n = (size / s) * (size / s);
    out[`cls_${s}`] = { data: new Float32Array(n) };
    out[`obj_${s}`] = { data: new Float32Array(n) };
    out[`bbox_${s}`] = { data: new Float32Array(n * 4) };
  }
  return out;
}

describe("YuNet decoding", () => {
  it("decodes a box the way OpenCV does", () => {
    const o = outputs();
    // Cell row 2, column 3 at stride 8 (8 columns): index 19.
    const i = 2 * 8 + 3;
    o.cls_8!.data[i] = 0.9;
    o.obj_8!.data[i] = 0.9;
    o.bbox_8!.data.set([0.5, 0.5, Math.log(2), Math.log(3)], i * 4);
    const [b] = decodeYunet(o, 64);
    expect(b!.score).toBeCloseTo(0.9);
    // Centre (3.5, 2.5) cells = (28, 20) px; 16 x 24 px.
    expect([b!.x, b!.y, b!.w, b!.h].map((v) => Math.round(v * 100) / 100)).toEqual([20, 8, 16, 24]);
  });

  it("skips weak cells and clamps scores", () => {
    const o = outputs();
    o.cls_16!.data[0] = 0.3;
    o.obj_16!.data[0] = 0.9;
    o.cls_32!.data[0] = 5;
    o.obj_32!.data[0] = 1;
    const found = decodeYunet(o, 64, 0.6);
    expect(found).toHaveLength(1);
    expect(found[0]!.score).toBe(1);
  });

  it("keeps the best of overlapping boxes", () => {
    const a = { x: 0, y: 0, w: 10, h: 10, score: 0.9 };
    const b = { x: 1, y: 1, w: 10, h: 10, score: 0.8 };
    const c = { x: 50, y: 50, w: 10, h: 10, score: 0.7 };
    expect(iou(a, b)).toBeGreaterThan(0.6);
    expect(nms([b, c, a])).toEqual([a, c]);
  });

  it("feeds BGR planes", () => {
    const px = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 0, 0, 0, 255, 1, 2, 3, 255]);
    expect(Array.from(toInput(px, 2))).toEqual([30, 60, 0, 3, 20, 50, 0, 2, 10, 40, 0, 1]);
  });
});

describe("face tracks", () => {
  const t = { fps: 10, from: 1, frames: [[0.1, 0.1, 0.2, 0.2], [], [], [], [0.5, 0.5, 0.1, 0.1, 0.7, 0.1, 0.1, 0.1], []] };
  it("blurs the faces of the samples around a moment too", () => {
    expect(facesAt(t, 1)).toEqual([[0.1, 0.1, 0.2, 0.2]]);
    expect(facesAt(t, 1.2)).toEqual([[0.1, 0.1, 0.2, 0.2], [0.5, 0.5, 0.1, 0.1], [0.7, 0.1, 0.1, 0.1]]);
    expect(facesAt(t, 1.5)).toHaveLength(2);
    expect(facesAt(t, 0)).toEqual([]);
  });
  it("knows what it covers and the most faces at once", () => {
    expect(facesCover(t, 1, 1.5)).toBe(true);
    expect(facesCover(t, 0.5, 1.5)).toBe(false);
    expect(mostFaces(t)).toBe(2);
  });
});
