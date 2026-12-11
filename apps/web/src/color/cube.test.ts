import { describe, expect, it } from "vitest";
import { CubeError, parseCube, sampleLut } from "./cube";

function cube(size: number, f: (r: number, g: number, b: number) => [number, number, number], header = ""): string {
  const lines = [`TITLE "Test look"`, `LUT_3D_SIZE ${size}`, header];
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) lines.push(f(r / (size - 1), g / (size - 1), b / (size - 1)).map((v) => v.toFixed(6)).join(" "));
  return lines.join("\n");
}

describe(".cube LUTs", () => {
  it("reads the title, size and values, red fastest", () => {
    const lut = parseCube(cube(3, (r, g, b) => [r, g, b]));
    expect(lut.title).toBe("Test look");
    expect(lut.size).toBe(3);
    expect(lut.data.length).toBe(81);
    expect(Array.from(lut.data.slice(3, 6))).toEqual([32768, 0, 0]);
    expect(sampleLut(lut, [0.25, 0.5, 0.75]).map((v) => +v.toFixed(3))).toEqual([0.25, 0.5, 0.75]);
  });
  it("applies a look with trilinear blending", () => {
    const invert = parseCube(cube(5, (r, g, b) => [1 - r, 1 - g, 1 - b]));
    expect(sampleLut(invert, [0.1, 0.6, 1]).map((v) => +v.toFixed(3))).toEqual([0.9, 0.4, 0]);
  });
  it("scales a non-default domain to 0..1", () => {
    const lut = parseCube(cube(2, (r, g, b) => [r * 2, g * 2, b * 2], "DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2"));
    expect(lut.data[lut.data.length - 1]).toBe(65535);
  });
  it("explains what is wrong with bad files", () => {
    expect(() => parseCube("LUT_1D_SIZE 1024\n0 0 0")).toThrow(CubeError);
    expect(() => parseCube("LUT_3D_SIZE 2\n0 0 0")).toThrow(/8 colours but has 1/);
    expect(() => parseCube("0 0 0")).toThrow(/LUT_3D_SIZE/);
  });
});
