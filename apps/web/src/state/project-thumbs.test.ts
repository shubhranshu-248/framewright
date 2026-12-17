import { describe, expect, it } from "vitest";
import { THUMB_WIDTH, forgetProjectThumb, projectThumb, thumbSize } from "./project-thumbs";

describe("project pictures", () => {
  it("keeps the frame's shape inside a 16:9 box", () => {
    expect(thumbSize(1920, 1080)).toEqual({ width: THUMB_WIDTH, height: 108 });
    expect(thumbSize(1080, 1920)).toEqual({ width: 61, height: 108 });
    expect(thumbSize(1080, 1080)).toEqual({ width: 108, height: 108 });
    expect(thumbSize(100, 50)).toEqual({ width: 100, height: 50 });
    expect(thumbSize(0, 0)).toEqual({ width: THUMB_WIDTH, height: 108 });
  });
  it("reads a kept picture and forgets it", () => {
    localStorage.setItem("fw.projectThumb.p1", "data:image/jpeg;base64,AAA");
    expect(projectThumb("p1")).toBe("data:image/jpeg;base64,AAA");
    forgetProjectThumb("p1");
    expect(projectThumb("p1")).toBeNull();
    expect(localStorage.getItem("fw.projectThumb.p1")).toBeNull();
  });
});
