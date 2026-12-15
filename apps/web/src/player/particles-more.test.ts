import { describe, expect, it } from "vitest";
import { defaultParticleCount, particlesAt } from "./particles";

describe("rain", () => {
  it("falls fast, slanting, and stays around the frame", () => {
    const a = particlesAt("rain", 100, "", 0, 1920, 1080);
    const b = particlesAt("rain", 100, "", 0.05, 1920, 1080);
    // In a twentieth of a second most drops fall over 60 px (the rest wrapped to the top).
    expect(a.filter((p, i) => b[i]!.y - p.y > 60).length).toBeGreaterThan(80);
    for (const p of particlesAt("rain", 200, "", 12.7, 1920, 1080)) {
      expect(p.y).toBeGreaterThanOrEqual(-80);
      expect(p.y).toBeLessThan(1160);
      expect(p.x).toBeGreaterThanOrEqual(-80);
      expect(p.x).toBeLessThan(2000);
    }
    expect(particlesAt("rain", 10, "", 3, 1920, 1080)).toEqual(particlesAt("rain", 10, "", 3, 1920, 1080));
  });
});

describe("light leaks", () => {
  it("are a few huge warm glows on the edges, breathing over time", () => {
    const ls = particlesAt("leaks", 4, "", 1, 1920, 1080);
    expect(ls).toHaveLength(4);
    for (const p of ls) {
      expect(p.size).toBeGreaterThan(600);
      const onEdge = p.x < 0 || p.x > 1920 || p.y < 0 || p.y > 1080;
      expect(onEdge).toBe(true);
      expect(p.alpha).toBeLessThanOrEqual(0.6);
      expect(p.color).toMatch(/^#ff/);
    }
    const later = particlesAt("leaks", 4, "", 3, 1920, 1080);
    expect(later.some((p, i) => Math.abs(p.alpha - ls[i]!.alpha) > 0.01)).toBe(true);
  });

  it("start with few leaks and many raindrops", () => {
    expect(defaultParticleCount("leaks")).toBeLessThan(10);
    expect(defaultParticleCount("rain")).toBeGreaterThan(100);
    expect(defaultParticleCount("dust")).toBe(60);
  });
});
