import { describe, expect, it } from "vitest";
import { NEUTRAL_GRADE } from "@framewright/engine-wasm";
import { gradeLinear, wheelDir, wheelUniform } from "../player/compositor";
import { nudge, puckFromPointer, puckHue, wheelPixel, wheelsTouched } from "./wheels";

describe("colour wheels", () => {
  it("a puck pushes towards its hue and away from the others, summing to zero", () => {
    const [r, g, b] = wheelDir(1000, 0);
    expect(r).toBeCloseTo(1);
    expect(g).toBeCloseTo(-0.5);
    expect(b).toBeCloseTo(-0.5);
    const at120 = wheelDir(Math.cos((2 * Math.PI) / 3) * 1000, Math.sin((2 * Math.PI) / 3) * 1000);
    expect(at120[1]).toBeCloseTo(1);
    expect(at120[0] + at120[1] + at120[2]).toBeCloseTo(0);
  });

  it("centred wheels change nothing", () => {
    expect([...wheelUniform(NEUTRAL_GRADE)]).toEqual([...wheelUniform(undefined)]);
    const c = gradeLinear([0.3, 0.2, 0.1], NEUTRAL_GRADE);
    expect(c[0]).toBeCloseTo(0.3);
    expect(c[1]).toBeCloseTo(0.2);
    expect(c[2]).toBeCloseTo(0.1);
  });

  it("lift tints the shadows more than the highlights", () => {
    const g = { ...NEUTRAL_GRADE, liftX: -1000 }; // towards cyan
    const dark = gradeLinear([0.02, 0.02, 0.02], g);
    const bright = gradeLinear([0.9, 0.9, 0.9], g);
    expect(dark[2]! - dark[0]!).toBeGreaterThan(0.1);
    expect(bright[2]! - bright[0]!).toBeLessThan(dark[2]! - dark[0]!);
  });

  it("gain tints the highlights, gamma the mid-tones", () => {
    const warm = gradeLinear([0.8, 0.8, 0.8], { ...NEUTRAL_GRADE, gainX: 600 });
    expect(warm[0]).toBeGreaterThan(warm[2]!);
    const mid = gradeLinear([0.2, 0.2, 0.2], { ...NEUTRAL_GRADE, gammaY: 800 }); // towards green-ish
    expect(mid[1]).toBeGreaterThan(mid[0]!);
    const black = gradeLinear([0, 0, 0], { ...NEUTRAL_GRADE, gammaY: 800 });
    expect(black[1]).toBeCloseTo(0);
  });

  it("offset moves every level, with or without colour", () => {
    expect(gradeLinear([0, 0, 0], { ...NEUTRAL_GRADE, offset: 100 })[0]).toBeCloseTo(0.1);
    const blue = gradeLinear([0.5, 0.5, 0.5], { ...NEUTRAL_GRADE, offsetX: -500, offsetY: -866 });
    expect(blue[2]).toBeGreaterThan(blue[0]!);
  });

  it("pointer positions stay inside the disc, y up", () => {
    expect(puckFromPointer(50, 0, 50)).toEqual([1000, 0]);
    expect(puckFromPointer(0, -25, 50)).toEqual([0, 500]);
    const [x, y] = puckFromPointer(100, 100, 50);
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(1001);
    expect(nudge(0, 0, 0, 25)).toEqual([0, 25]);
    expect(nudge(990, 0, 25, 0)).toEqual([1000, 0]);
  });

  it("reports the hue a puck points at", () => {
    expect(puckHue(0, 0)).toEqual({ hue: 0, amount: 0 });
    expect(puckHue(0, 1000).hue).toBeCloseTo(90);
    expect(puckHue(-500, 0).amount).toBeCloseTo(0.5);
    expect(wheelsTouched(NEUTRAL_GRADE)).toBe(false);
    expect(wheelsTouched({ ...NEUTRAL_GRADE, gainY: 5 })).toBe(true);
  });
});

describe("wheel picture", () => {
  it("is dark in the middle, coloured at the rim with red on the right", () => {
    const mid = wheelPixel(0, 0)!;
    expect(Math.max(...mid) - Math.min(...mid)).toBe(0);
    const right = wheelPixel(1, 0)!;
    expect(right[0]).toBeGreaterThan(right[1]!);
    expect(right[0]).toBeGreaterThan(right[2]!);
    const top = wheelPixel(0, 0.99)!; // hue 90: yellow-green
    expect(top[1]).toBeGreaterThan(top[2]!);
    expect(wheelPixel(0.8, 0.8)).toBeNull();
  });
});
