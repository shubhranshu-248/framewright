import { describe, expect, it } from "vitest";
import { particlesAt, rand } from "./particles";
import { titleLabel } from "../timeline/draw";

describe("particles", () => {
  it("draws the same frame every time, from the particle's number and the time", () => {
    expect(rand(3, 1)).toBe(rand(3, 1));
    expect(rand(3, 1)).not.toBe(rand(4, 1));
    expect(particlesAt("snow", 50, "", 1.25, 1920, 1080)).toEqual(particlesAt("snow", 50, "", 1.25, 1920, 1080));
  });

  it("lets snow and confetti fall and bubbles rise, staying around the frame", () => {
    const a = particlesAt("snow", 40, "", 0, 1920, 1080);
    const b = particlesAt("snow", 40, "", 0.1, 1920, 1080);
    const fell = a.filter((p, i) => b[i]!.y > p.y).length;
    expect(fell).toBeGreaterThan(30);
    const up0 = particlesAt("bubbles", 40, "", 0, 1920, 1080);
    const up1 = particlesAt("bubbles", 40, "", 0.1, 1920, 1080);
    expect(up0.filter((p, i) => up1[i]!.y < p.y).length).toBeGreaterThan(30);
    for (const p of particlesAt("confetti", 200, "", 37.3, 1920, 1080)) {
      expect(p.y).toBeGreaterThan(-60);
      expect(p.y).toBeLessThan(1140);
    }
  });

  it("uses one colour when given, and fades sparks as they rise", () => {
    expect(new Set(particlesAt("confetti", 30, "#123456", 2, 640, 360).map((p) => p.color))).toEqual(new Set(["#123456"]));
    for (const p of particlesAt("sparks", 60, "", 3.3, 1920, 1080)) expect(p.alpha).toBeLessThanOrEqual(1);
  });

  it("labels particle clips on the timeline", () => {
    expect(titleLabel({ text: "", size: 96, color: "#fff", x: 0, y: 0, backdrop: false, particles: "snow" })).toBe("✦  Snow");
    expect(titleLabel({ text: "Hi\nthere", size: 96, color: "#fff", x: 0, y: 0, backdrop: false, particles: "snow" })).toBe("T  Hi");
  });
});
