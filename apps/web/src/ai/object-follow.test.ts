import { describe, expect, it } from "vitest";
import { followMask, maskArea, maskIou, promptPoints, wholeMask } from "./object-track";

const rect = (w: number, h: number, x0: number, y0: number, x1: number, y1: number) => {
  const m = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1;
  return m;
};

describe("following a picked object", () => {
  it("takes the whole thing over a part when SAM scores both well", () => {
    // part, person, nearly the whole frame
    expect(wholeMask([0.95, 0.9, 0.7], [0.01, 0.2, 0.5])).toBe(1);
    expect(wholeMask([0.95, 0.6, 0.5], [0.01, 0.2, 0.5])).toBe(0);
    expect(wholeMask([0.9, 0.9, 0.9], [0.01, 0.2, 0.95])).toBe(1);
  });
  it("keeps to the candidate that overlaps the last mask, and notices when it is lost", () => {
    const prev = rect(40, 40, 10, 10, 20, 30);
    const moved = rect(40, 40, 12, 10, 22, 30);
    const other = rect(40, 40, 30, 0, 40, 10);
    expect(maskIou(prev, moved)).toBeCloseTo(160 / 240);
    expect(followMask([other, moved], prev)).toBe(1);
    expect(followMask([other], prev)).toBe(-1);
    expect(maskArea(prev)).toBeCloseTo(200 / 1600);
  });
  it("prompts with points spread inside the mask", () => {
    const tall = rect(64, 64, 20, 4, 40, 60);
    const pts = promptPoints(tall, 64, 64);
    expect(pts.length).toBe(3);
    for (const p of pts) expect(tall[Math.floor(p.y * 64) * 64 + Math.floor(p.x * 64)]).toBe(1);
    expect(Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))).toBeGreaterThan(0.4);
    expect(promptPoints(new Uint8Array(64 * 64), 64, 64)).toEqual([]);
  });
});
