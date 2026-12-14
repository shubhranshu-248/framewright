import { describe, expect, it } from "vitest";
import { pixelBlocks } from "./faces";

describe("face pixelation", () => {
  it("uses fewer, bigger blocks the stronger it is", () => {
    expect(pixelBlocks(100)).toBe(8);
    expect(pixelBlocks(1)).toBeLessThanOrEqual(24);
    expect(pixelBlocks(60)).toBeGreaterThan(pixelBlocks(100));
    expect(pixelBlocks(0)).toBe(pixelBlocks(1));
  });
});
