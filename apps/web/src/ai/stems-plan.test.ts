import { describe, expect, it } from "vitest";
import { addWeighted, fadeWindow, normaliseBy, segmentOf, segmentStarts } from "./stems-plan";

describe("separation segments", () => {
  it("covers the whole sound with quarter overlaps", () => {
    expect(segmentStarts(100, 40)).toEqual([0, 30, 60, 90]);
    expect(segmentStarts(10, 40)).toEqual([0]);
    expect(segmentStarts(120, 40)).toEqual([0, 30, 60, 90]);
  });

  it("puts an unchanged signal back exactly (no seams)", () => {
    const seg = 40;
    const src = Float32Array.from({ length: 137 }, (_, i) => Math.sin(i / 3));
    const acc = new Float32Array(src.length);
    const weight = new Float32Array(src.length);
    const win = fadeWindow(seg);
    for (const s of segmentStarts(src.length, seg)) addWeighted(acc, weight, segmentOf(src, s, seg), s, win);
    normaliseBy(acc, weight);
    for (let i = 0; i < src.length; i++) expect(acc[i]).toBeCloseTo(src[i]!, 5);
  });

  it("fades in and out over the overlap", () => {
    const w = fadeWindow(8, 2);
    expect(Array.from(w).map((v) => Math.round(v * 100) / 100)).toEqual([0.33, 0.67, 1, 1, 1, 1, 0.67, 0.33]);
  });
});

describe("iSTFT window-sum", () => {
  it("matches the values the exported model computes", async () => {
    const { istftWindowSum } = await import("./stems-plan");
    const w = istftWindowSum();
    expect(w.length).toBe(347136);
    expect(w[0]).toBeCloseTo(1.25, 6);
    expect(w[1]).toBeCloseTo(1.2507664, 6);
    expect(w[2]).toBeCloseTo(1.2515316, 6);
    expect(w[w.length >> 1]).toBeCloseTo(1.5, 6);
    expect(w[w.length - 1]).toBeCloseTo(1.2507664, 6);
    expect(w[w.length - 2]).toBeCloseTo(1.2515316, 6);
  });
});
