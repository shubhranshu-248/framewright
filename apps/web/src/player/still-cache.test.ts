import { describe, expect, it, vi } from "vitest";

vi.mock("./canvas", () => ({
  makeCanvas: (width: number, height: number) => ({ width, height, getContext: () => ({ clearRect() {}, drawImage() {} }) }),
}));

const { StillCache } = await import("./still-cache");

const frame = (timestamp: number, duration = 0.04) => ({ canvas: { width: 4, height: 4 } as HTMLCanvasElement, timestamp, duration });

describe("StillCache", () => {
  it("answers any time inside a cached frame, for the same decoder only", () => {
    const c = new StillCache(4);
    const a = {};
    const put = c.put(a, frame(1));
    expect(c.get(a, 1)).toBe(put);
    expect(c.get(a, 1.039)).toBe(put);
    expect(c.get(a, 1.04)).toBeNull();
    expect(c.get(a, 0.99)).toBeNull();
    expect(c.get({}, 1)).toBeNull();
  });

  it("drops the least recently used frame", () => {
    const c = new StillCache(2);
    const a = {};
    c.put(a, frame(0));
    c.put(a, frame(1));
    c.get(a, 0);
    c.put(a, frame(2));
    expect(c.get(a, 1)).toBeNull();
    expect(c.get(a, 0)).not.toBeNull();
    expect(c.get(a, 2)).not.toBeNull();
  });
});
