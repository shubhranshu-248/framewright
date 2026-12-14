import { describe, expect, it } from "vitest";
import { GRADE_RANGE } from "@framewright/engine-wasm";
import { FILM_LOOKS } from "./film-looks";
import { glowWeight, grainUniform } from "../player/compositor";

describe("film looks", () => {
  it("stay inside every engine limit", () => {
    for (const look of FILM_LOOKS) {
      for (const [k, v] of Object.entries(look.grade)) {
        const [lo, hi] = GRADE_RANGE[k as keyof typeof GRADE_RANGE];
        expect(v, `${look.id} ${k}`).toBeGreaterThanOrEqual(lo);
        expect(v, `${look.id} ${k}`).toBeLessThanOrEqual(hi);
      }
      for (const curve of [look.curves.master, look.curves.red, look.curves.green, look.curves.blue]) {
        if (!curve.length) continue;
        expect(curve.length).toBeGreaterThanOrEqual(2);
        curve.forEach(([x, y], i) => {
          expect(x <= 1000 && y <= 1000).toBe(true);
          if (i) expect(x).toBeGreaterThan(curve[i - 1]![0]);
        });
      }
      for (const v of Object.values(look.effects)) expect(v >= 0 && v <= 1000).toBe(true);
    }
    expect(new Set(FILM_LOOKS.map((l) => l.id)).size).toBe(FILM_LOOKS.length);
  });

  it("glow comes only from the bright parts", () => {
    expect(glowWeight(0.4)).toBe(0);
    expect(glowWeight(1)).toBeCloseTo(1, 9);
    expect(glowWeight(0.775)).toBeCloseTo(0.25, 5);
  });

  it("grain changes from frame to frame and is off at zero", () => {
    const fx = { blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 500 };
    expect(grainUniform(fx, 1)[0]).toBe(0.5);
    expect(grainUniform(fx, 1)[1]).not.toBe(grainUniform(fx, 1 + 1 / 30)[1]);
    expect(grainUniform({ ...fx, grain: 0 }, 1)[1]).toBe(0);
  });

  it("passes denoise to the shader beside the grain", () => {
    expect(grainUniform({ blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 0, denoise: 600 }, 1)[2]).toBeCloseTo(0.6);
    expect(grainUniform({ blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 0 }, 1)[2]).toBe(0);
  });
});
