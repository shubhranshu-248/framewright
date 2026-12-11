import { describe, expect, it } from "vitest";
import { PRESETS, shapeOf, shapeWarning } from "./presets";
import { FORMATS, SIZES } from "./formats";

const byId = (id: string) => PRESETS.find((p) => p.id === id)!;

describe("export presets", () => {
  it("only use known formats and sizes", () => {
    for (const p of PRESETS) {
      expect(FORMATS.some((f) => f.id === p.format)).toBe(true);
      expect(SIZES.some((s) => s.id === p.size)).toBe(true);
    }
  });

  it("know the frame shape", () => {
    expect(shapeOf({ width: 1920, height: 1080 })).toBe("landscape");
    expect(shapeOf({ width: 1080, height: 1920 })).toBe("vertical");
    expect(shapeOf({ width: 1080, height: 1080 })).toBe("square");
  });

  it("warn when the project's shape does not suit the destination", () => {
    expect(shapeWarning(byId("youtube-1080"), { width: 1920, height: 1080 })).toBeNull();
    expect(shapeWarning(byId("shorts"), { width: 1920, height: 1080 })).toMatch(/vertical/);
    expect(shapeWarning(byId("shorts"), { width: 1080, height: 1920 })).toBeNull();
    expect(shapeWarning(byId("podcast"), { width: 1920, height: 1080 })).toBeNull();
  });
});
