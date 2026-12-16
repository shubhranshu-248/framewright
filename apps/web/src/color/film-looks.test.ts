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

describe("skin smoothing", () => {
  it("finds skin of every tone and leaves sky, grass, white and pure red alone", async () => {
    const { skinWeight } = await import("../player/compositor");
    for (const c of [[0.92, 0.76, 0.65], [0.78, 0.57, 0.44], [0.45, 0.3, 0.22]] as const) expect(skinWeight(c)).toBeGreaterThan(0.9);
    for (const c of [[0.4, 0.6, 0.9], [0.3, 0.6, 0.2], [0.95, 0.95, 0.95], [0.9, 0.1, 0.1], [0.05, 0.03, 0.02]] as const) expect(skinWeight(c)).toBe(0);
  });
  it("passes the amount to the shader in the last grain lane", () => {
    expect(grainUniform({ blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 0, smoothSkin: 500 }, 1)[3]).toBeCloseTo(0.5);
  });
});

describe("effect looks", () => {
  it("includes old film, night vision and thermal", () => {
    const ids = FILM_LOOKS.map((l) => l.id);
    for (const id of ["oldfilm", "nightvision", "thermal"]) expect(ids).toContain(id);
  });
  it("thermal runs cold blue to hot white", () => {
    const t = FILM_LOOKS.find((l) => l.id === "thermal")!;
    expect(t.curves.blue[0]![1]).toBeGreaterThan(t.curves.red[0]![1]);
    expect(t.curves.red.at(-1)![1]).toBe(1000);
    expect(t.curves.green.at(-1)![1]).toBe(1000);
  });
});
