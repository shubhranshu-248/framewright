import { describe, expect, it } from "vitest";
import { EDIT_DEFAULTS, clampSize, loadSizes } from "./Splitters";

describe("edit page sizes", () => {
  it("keeps sizes inside their limits", () => {
    expect(clampSize("top", 95)).toBe(80);
    expect(clampSize("left", 3)).toBe(12);
    expect(clampSize("right", 30.04)).toBe(30);
    expect(clampSize("top", Number.NaN)).toBe(EDIT_DEFAULTS.top);
  });
  it("falls back to the defaults for missing or broken saved sizes", () => {
    expect(loadSizes(null)).toEqual(EDIT_DEFAULTS);
    expect(loadSizes("not json")).toEqual(EDIT_DEFAULTS);
    expect(loadSizes('{"top":40,"left":"x"}')).toEqual({ ...EDIT_DEFAULTS, top: 40 });
  });
});
