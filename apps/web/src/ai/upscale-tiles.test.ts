import { describe, expect, it } from "vitest";
import { needsUpscale, tilesFor, toPlanar, writeTile } from "./upscale-tiles";

describe("tilesFor", () => {
  it("covers the picture once, with margins clipped to the edges", () => {
    const tiles = tilesFor(600, 300, 256, 16);
    expect(tiles).toHaveLength(6);
    const covered = new Uint8Array(600 * 300);
    for (const t of tiles) for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) covered[y * 600 + x]!++;
    expect(covered.every((c) => c === 1)).toBe(true);
    expect(tiles[0]).toMatchObject({ rx: 0, ry: 0, rw: 272, rh: 272 });
    expect(tiles[1]).toMatchObject({ x: 256, rx: 240, rw: 288 });
    expect(tiles[5]).toMatchObject({ x: 512, w: 88, rx: 496, rw: 104, y: 256, h: 44, ry: 240, rh: 60 });
  });
  it("gives nothing for an empty picture", () => {
    expect(tilesFor(0, 10)).toEqual([]);
  });
});

describe("needsUpscale", () => {
  it("only when the frame stretches the picture by more than a quarter", () => {
    expect(needsUpscale(640, 360, 1920, 1080)).toBe(true);
    expect(needsUpscale(1600, 900, 1920, 1080)).toBe(false);
    expect(needsUpscale(1920, 1080, 1920, 1080)).toBe(false);
    expect(needsUpscale(1080, 1920, 1920, 1080)).toBe(false);
    expect(needsUpscale(0, 0, 1920, 1080)).toBe(false);
  });
});

describe("toPlanar / writeTile", () => {
  it("round-trips a tile through a 2x model that repeats pixels", () => {
    const w = 4;
    const h = 2;
    const rgba = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) % 256));
    const planar = toPlanar(rgba, w, h);
    expect(planar[0]).toBeCloseTo(rgba[0]! / 255);
    expect(planar[w * h]).toBeCloseTo(rgba[1]! / 255);
    // A stand-in model: nearest-neighbour 2x.
    const k = 2;
    const n = w * h * k * k;
    const up = new Float32Array(n * 3);
    for (let c = 0; c < 3; c++) for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) up[c * n + y * w * k + x] = planar[c * w * h + Math.floor(y / k) * w + Math.floor(x / k)]!;
    const dest = new Uint8ClampedArray(w * k * h * k * 4);
    const [tile] = tilesFor(w, h, 256, 16);
    writeTile(dest, w * k, tile!, up, k);
    expect(Array.from(dest.slice(0, 4))).toEqual([rgba[0], rgba[1], rgba[2], 255]);
    expect(Array.from(dest.slice(4, 8))).toEqual([rgba[0], rgba[1], rgba[2], 255]);
    const last = (h * k - 1) * w * k + (w * k - 1);
    expect(Array.from(dest.slice(last * 4, last * 4 + 3))).toEqual([rgba[(w * h - 1) * 4], rgba[(w * h - 1) * 4 + 1], rgba[(w * h - 1) * 4 + 2]]);
  });
  it("keeps only the tile's own area of a read with margins", () => {
    const tiles = tilesFor(4, 1, 2, 1);
    const t = tiles[1]!; // writes x 2..3, reads x 1..3
    expect(t).toMatchObject({ x: 2, w: 2, rx: 1, rw: 3 });
    const planar = new Float32Array(3 * 3);
    planar.set([0.1, 0.2, 0.3], 0);
    const dest = new Uint8ClampedArray(4 * 4);
    writeTile(dest, 4, t, planar, 1);
    expect(dest[2 * 4]).toBe(Math.round(0.2 * 255));
    expect(dest[3 * 4]).toBe(Math.round(0.3 * 255));
    expect(dest[0]).toBe(0);
  });
});
