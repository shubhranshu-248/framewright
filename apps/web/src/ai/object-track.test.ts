import { describe, expect, it } from "vitest";
import { bestMask, insidePoint, mediaPoint, walkOrder } from "./object-track";

describe("object tracking helpers", () => {
  it("maps a point in the frame onto the media picture behind its bars", () => {
    // A 9:16 phone clip in a 16:9 frame: bars left and right.
    const p = mediaPoint(0.5, 0.25, 16 / 9, 9 / 16);
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(0.25);
    const edge = mediaPoint(0.5 - (9 / 16 / (16 / 9)) / 2, 0.5, 16 / 9, 9 / 16);
    expect(edge.x).toBeCloseTo(0);
    // A wide clip in a vertical frame: bars above and below.
    expect(mediaPoint(0.3, 0.5, 9 / 16, 16 / 9).y).toBeCloseTo(0.5);
    expect(mediaPoint(0.3, 0, 9 / 16, 16 / 9).y).toBe(0);
  });

  it("keeps the mask SAM scores best", () => {
    expect(bestMask([0.4, 0.91, 0.88])).toBe(1);
  });

  it("prompts the next frame from inside the mask, even when its middle is a hole", () => {
    const w = 20;
    const h = 20;
    const ring = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - 10, y - 10);
      if (d > 5 && d < 8) ring[y * w + x] = 1;
    }
    const p = insidePoint(ring, w, h)!;
    expect(ring[Math.floor(p.y * h) * w + Math.floor(p.x * w)]).toBe(1);
    const block = new Uint8Array(w * h);
    for (let y = 2; y < 6; y++) for (let x = 12; x < 18; x++) block[y * w + x] = 1;
    const q = insidePoint(block, w, h)!;
    expect(q.x).toBeCloseTo(15 / 20, 1);
    expect(q.y).toBeCloseTo(4 / 20, 1);
  });

  it("gives up on an empty mask so the last point is kept", () => {
    expect(insidePoint(new Uint8Array(400), 20, 20)).toBeNull();
  });

  it("works from the picked frame forwards, then backwards", () => {
    expect(walkOrder(5, 2)).toEqual([2, 3, 4, 1, 0]);
    expect(walkOrder(3, 9)).toEqual([2, 1, 0]);
  });
});
