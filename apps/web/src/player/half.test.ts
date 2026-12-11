import { describe, expect, it } from "vitest";
import { toHalf } from "./compositor";

describe("half floats for LUT textures", () => {
  it("encodes 0..1 values", () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(0.75)).toBe(0x3a00);
    expect(toHalf(1 / 3)).toBe(0x3555);
    expect(toHalf(1e-6)).toBe(Math.round(1e-6 / 2 ** -24));
  });
});
