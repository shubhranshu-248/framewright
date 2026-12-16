import { describe, expect, it } from "vitest";
import { endScreenStyles } from "./shapes";

describe("end screen", () => {
  it("has a heading, two 16:9 frames side by side and a subscribe button on wide pictures", () => {
    const s = endScreenStyles(16 / 9);
    expect(s).toHaveLength(4);
    expect(s[0]!.text).toMatch(/Thanks/);
    expect(s[1]!.x).toBeLessThan(500);
    expect(s[2]!.x).toBeGreaterThan(500);
    expect(s[1]!.shapeW).toBe(380);
    expect(s[1]!.shapeH).toBe(380);
    expect(s[3]!.text).toBe("SUBSCRIBE");
  });
  it("stacks the frames on tall pictures, within the picture", () => {
    const s = endScreenStyles(9 / 16);
    expect(s[1]!.x).toBe(500);
    expect(s[2]!.y).toBeGreaterThan(s[1]!.y);
    for (const t of s) expect((t.shapeH ?? 0) <= 1000 && t.y >= 0 && t.y <= 1000).toBe(true);
  });
});
