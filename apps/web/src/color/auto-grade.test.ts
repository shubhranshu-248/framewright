import { describe, expect, it } from "vitest";
import { NEUTRAL_GRADE } from "@framewright/engine-wasm";
import { gradeLinear } from "../player/compositor";
import { AUTO_KEYS, AUTO_MID, autoKeys, autoTarget, fitGrade, statsOf, type Rgb } from "./auto-grade";

/** A deterministic "scene": a spread of greys and colours. */
function scene(): Rgb[] {
  const out: Rgb[] = [];
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 3000; i++) {
    const y = 0.01 + 0.6 * rnd() ** 2;
    const h = rnd();
    const k = 0.3 * rnd();
    out.push([y * (1 + k * Math.cos(6.28 * h)), y * (1 + k * Math.cos(6.28 * h + 2.1)), y * (1 + k * Math.cos(6.28 * h + 4.2))]);
  }
  return out;
}

describe("auto colour", () => {
  it("removes a warm cast and lifts an underexposed frame", () => {
    const cast = { ...NEUTRAL_GRADE, exposure: -1500, temperature: 500 };
    const shot = scene().map((c) => gradeLinear(c, cast));
    const before = statsOf(shot);
    const g = fitGrade(shot, autoTarget(before), NEUTRAL_GRADE, AUTO_KEYS);
    const after = statsOf(shot.map((c) => gradeLinear(c, g)));
    expect(g.temperature).toBeLessThan(-200);
    expect(g.exposure).toBeGreaterThan(300);
    expect(Math.abs(after.rg)).toBeLessThan(Math.abs(before.rg) / 3);
    expect(Math.abs(after.bg)).toBeLessThan(Math.abs(before.bg) / 3);
    expect(after.p50).toBeGreaterThan(before.p50);
  });

  it("keeps white balance on a frame with nothing grey (grass, sky)", () => {
    const shot: Rgb[] = scene().map(([r, , b], i) => (i % 2 ? [r * 0.2, r, b * 0.3] : [r * 0.3, r * 0.6, b * 1.4]));
    const stats = statsOf(shot);
    expect(autoKeys(stats)).toEqual(["exposure", "contrast"]);
    const g = fitGrade(shot, autoTarget(stats), NEUTRAL_GRADE, autoKeys(stats));
    expect(g.temperature).toBe(0);
    expect(g.tint).toBe(0);
  });

  it("does not darken a bright scene that is still within reason", () => {
    const shot = scene().map((c) => gradeLinear(c, { ...NEUTRAL_GRADE, exposure: 700 }));
    const before = statsOf(shot);
    expect(before.p50).toBeLessThan(AUTO_MID[1]);
    expect(before.p50).toBeGreaterThan(AUTO_MID[0]);
    const g = fitGrade(shot, autoTarget(before), NEUTRAL_GRADE, AUTO_KEYS);
    expect(Math.abs(g.exposure)).toBeLessThan(150);
  });

  it("leaves a neutral, well-exposed frame nearly alone", () => {
    const shot = scene();
    const g = fitGrade(shot, autoTarget(statsOf(shot)));
    expect(Math.abs(g.temperature)).toBeLessThan(120);
    expect(Math.abs(g.tint)).toBeLessThan(120);
    expect(Math.abs(g.exposure)).toBeLessThan(800);
  });

  it("matches one shot to another's look", () => {
    const base = scene();
    const ref = base.map((c) => gradeLinear(c, { ...NEUTRAL_GRADE, temperature: 300, exposure: 400 }));
    const shot = base.map((c) => gradeLinear(c, { ...NEUTRAL_GRADE, temperature: -300, exposure: -600 }));
    const g = fitGrade(shot, statsOf(ref));
    const after = statsOf(shot.map((c) => gradeLinear(c, g)));
    const want = statsOf(ref);
    expect(Math.abs(after.p50 - want.p50)).toBeLessThan(0.15);
    expect(Math.abs(after.rg - want.rg)).toBeLessThan(0.05);
    expect(Math.abs(after.bg - want.bg)).toBeLessThan(0.05);
  });

  it("keeps the clip's other settings", () => {
    const shot = scene();
    const g = fitGrade(shot, autoTarget(statsOf(shot)), { ...NEUTRAL_GRADE, lift: 120, gamma: 1100 });
    expect(g.lift).toBe(120);
    expect(g.gamma).toBe(1100);
  });
});

describe("frame sample", () => {
  it("keeps the picture's shape so a vertical clip has no bars to measure", async () => {
    const { sampleSize } = await import("./frame-sample");
    expect(sampleSize(1080, 1920)).toEqual([108, 192]);
    expect(sampleSize(1920, 1080)).toEqual([192, 108]);
    expect(sampleSize(0, 0)).toEqual([192, 108]);
  });
});
