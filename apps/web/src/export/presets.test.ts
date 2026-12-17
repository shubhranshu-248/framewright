import { describe, expect, it } from "vitest";
import { PRESETS, defaultPresetFor, lengthWarning, shapeOf, shapeWarning } from "./presets";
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

describe("lengthWarning", () => {
  it("warns only past the destination's limit", () => {
    expect(lengthWarning(byId("x"), 140)).toBeNull();
    expect(lengthWarning(byId("x"), 200)).toBe("X (Twitter) takes up to 2:20 and this export is 3:20: set In and Out (or a range marker) to export a part");
    expect(lengthWarning(byId("youtube-1080"), 36000)).toBeNull();
    expect(lengthWarning(byId("linkedin"), 600)).toBeNull();
  });
});

describe("defaultPresetFor", () => {
  it("starts on the platform that fits the frame", () => {
    expect(defaultPresetFor({ width: 1920, height: 1080 })).toBe("youtube-1080");
    expect(defaultPresetFor({ width: 1080, height: 1920 })).toBe("shorts");
    expect(defaultPresetFor({ width: 1080, height: 1080 })).toBe("instagram-feed");
    for (const f of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) expect(shapeWarning(PRESETS.find((p) => p.id === defaultPresetFor(f))!, f)).toBeNull();
  });
});
