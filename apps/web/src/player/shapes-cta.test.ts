import { describe, expect, it } from "vitest";
import { shapeBox, shapePreset } from "./shapes";

describe("call-to-action presets", () => {
  for (const kind of ["subscribe", "follow"] as const) {
    it(`${kind} is a full pill around its text, animated in`, () => {
      const s = shapePreset(kind, 16 / 9);
      expect(s.shape).toBe("rect");
      expect(s.radius).toBe(100);
      expect(s.text.length).toBeGreaterThan(0);
      expect(s.animation && s.animation !== "none").toBeTruthy();
      const b = shapeBox(s, 1920, 1080);
      // Inside the frame, in the lower part.
      expect(b.left).toBeGreaterThan(0);
      expect(b.left + b.w).toBeLessThan(1920);
      expect(b.top).toBeGreaterThan(540);
      expect(b.top + b.h).toBeLessThan(1080);
    });
  }
});
