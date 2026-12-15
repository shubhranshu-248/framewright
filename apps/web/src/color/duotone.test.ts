import { describe, expect, it } from "vitest";
import { applyCurves } from "./curves";
import { DUOTONES, FILM_LOOKS, duotoneLook } from "./film-looks";

describe("duotone", () => {
  it("maps black to the dark colour and white to the light one", () => {
    const look = duotoneLook("#1b1f6b", "#ff7ac8");
    expect(look.grade.saturation).toBe(0);
    const black = applyCurves([0, 0, 0], look.curves).map((v) => Math.round(v * 255));
    const white = applyCurves([1, 1, 1], look.curves).map((v) => Math.round(v * 255));
    expect(black).toEqual([0x1b, 0x1f, 0x6b]);
    expect(white).toEqual([0xff, 0x7a, 0xc8]);
    // A mid grey lands between the two.
    const mid = applyCurves([0.5, 0.5, 0.5], look.curves);
    expect(mid[0]).toBeGreaterThan(0x1b / 255);
    expect(mid[0]).toBeLessThan(1);
  });

  it("works when the light colour is darker in a channel", () => {
    const look = duotoneLook("#ffffff", "#000000");
    expect(applyCurves([0, 0, 0], look.curves)[0]).toBeCloseTo(1);
    expect(applyCurves([1, 1, 1], look.curves)[0]).toBeCloseTo(0);
  });

  it("lists the ready pairs among the film looks", () => {
    for (const d of DUOTONES) expect(FILM_LOOKS.some((l) => l.id === d.id)).toBe(true);
  });
});
