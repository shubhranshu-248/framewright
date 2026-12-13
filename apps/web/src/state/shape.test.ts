import { describe, expect, it } from "vitest";
import { shapeOf, shownSize } from "./shape";

describe("frame shape", () => {
  it("picks the nearest shape", () => {
    expect(shapeOf(1920, 1080)).toBe("16:9");
    expect(shapeOf(1080, 1920)).toBe("9:16");
    expect(shapeOf(1080, 1080)).toBe("1:1");
    expect(shapeOf(1440, 1080)).toBe("16:9");
    expect(shapeOf(1080, 1350)).toBe("9:16");
  });
  it("turns a phone video's stored size by its rotation", () => {
    expect(shownSize({ width: 1920, height: 1080, rotation: 90 })).toEqual({ width: 1080, height: 1920 });
    expect(shownSize({ width: 1920, height: 1080, rotation: 180 })).toEqual({ width: 1920, height: 1080 });
  });
});
