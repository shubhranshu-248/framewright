import { describe, expect, it } from "vitest";
import { NEUTRAL_GRADE } from "@framewright/engine-wasm";
import { gradeLinear, gradeUniform } from "./compositor";

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe("colour grade maths", () => {
  it("changes nothing when neutral", () => {
    close(gradeLinear([0.5, 0.2, 0.05], NEUTRAL_GRADE), [0.5, 0.2, 0.05]);
    expect([...gradeUniform(undefined)]).toEqual([...gradeUniform(NEUTRAL_GRADE)]);
  });
  it("doubles light per stop of exposure", () => {
    close(gradeLinear([0.1, 0.2, 0.3], { ...NEUTRAL_GRADE, exposure: 1000 }), [0.2, 0.4, 0.6]);
  });
  it("turns black and white at zero saturation, keeping luminance", () => {
    const [r, g, b] = gradeLinear([1, 0, 0], { ...NEUTRAL_GRADE, saturation: 0 });
    close([r, g, b], [0.2126, 0.2126, 0.2126]);
  });
  it("pivots contrast on mid-grey", () => {
    const g = { ...NEUTRAL_GRADE, contrast: 1500 };
    close(gradeLinear([0.18, 0.18, 0.18], g), [0.18, 0.18, 0.18]);
    expect(gradeLinear([0.5, 0.5, 0.5], g)[0]).toBeGreaterThan(0.5);
    expect(gradeLinear([0.05, 0.05, 0.05], g)[0]).toBeLessThan(0.05);
  });
  it("warms by raising red and lowering blue", () => {
    const [r, , b] = gradeLinear([0.5, 0.5, 0.5], { ...NEUTRAL_GRADE, temperature: 1000 });
    expect(r).toBeGreaterThan(0.5);
    expect(b).toBeLessThan(0.5);
  });
  it("lifts blacks and brightens mids with gamma", () => {
    expect(gradeLinear([0, 0, 0], { ...NEUTRAL_GRADE, lift: 100 })[0]).toBeCloseTo(0.1);
    expect(gradeLinear([0.25, 0.25, 0.25], { ...NEUTRAL_GRADE, gamma: 2000 })[0]).toBeCloseTo(0.5);
  });
});
