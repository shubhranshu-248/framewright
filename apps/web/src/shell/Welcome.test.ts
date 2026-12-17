import { describe, expect, it } from "vitest";
import { isBlankProject } from "./Welcome";

describe("start screen", () => {
  it("shows only for a project with no media and an empty timeline", () => {
    expect(isBlankProject(null)).toBe(false);
    expect(isBlankProject({ media: [], tracks: [{ clips: [] }, { clips: [] }] })).toBe(true);
    expect(isBlankProject({ media: [{}], tracks: [{ clips: [] }] })).toBe(false);
    expect(isBlankProject({ media: [], tracks: [{ clips: [{}] }] })).toBe(false);
  });
});
