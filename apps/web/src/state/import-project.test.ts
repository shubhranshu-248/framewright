import { describe, expect, it } from "vitest";
import { isProjectFile } from "./import";

describe("importing a project file", () => {
  it("knows project files and packages by name", () => {
    expect(isProjectFile({ name: "Trip.framewright" })).toBe(true);
    expect(isProjectFile({ name: "Trip.ZIP" })).toBe(true);
    expect(isProjectFile({ name: "clip.mp4" })).toBe(false);
    expect(isProjectFile({ name: "brand-kit.framewright.json" })).toBe(false);
  });
});
