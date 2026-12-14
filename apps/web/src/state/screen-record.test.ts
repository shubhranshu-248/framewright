import { describe, expect, it } from "vitest";
import { bubbleMask, bubbleTransform, cornerTransform, pickMime } from "./screen-record";

describe("pickMime", () => {
  it("prefers MP4, falls back to WebM, and says when neither records", () => {
    expect(pickMime(() => true)).toEqual({ mime: "video/mp4;codecs=avc1.640028,mp4a.40.2", ext: "mp4" });
    expect(pickMime((t) => t.startsWith("video/webm;codecs=vp8"))).toEqual({ mime: "video/webm;codecs=vp8,opus", ext: "webm" });
    expect(pickMime(() => false)).toBeNull();
  });
});

describe("cornerTransform", () => {
  it("puts a same-shape camera in the lower right corner", () => {
    expect(cornerTransform(1920, 1080, 1280, 720)).toMatchObject({ scale: 280, x: 330, y: -307 });
  });
  it("keeps a 4:3 camera the same width and margin", () => {
    expect(cornerTransform(1920, 1080, 640, 480)).toMatchObject({ scale: 373, x: 330, y: -260 });
  });
});

describe("camera bubble", () => {
  it("cuts a circle as tall as the picture", () => {
    expect(bubbleMask(1280, 720)).toMatchObject({ shape: "ellipse", x: 500, y: 500, width: 563, height: 1000 });
    expect(bubbleMask(720, 1280)).toMatchObject({ width: 1000, height: 563 });
  });
  it("sizes the circle to 22% of the frame width in the lower right", () => {
    // 16:9 camera in a 16:9 frame: the circle is 0.5625 of the width at full size.
    const t = bubbleTransform(1920, 1080, 1280, 720);
    expect(t.scale).toBe(391);
    expect(t.x).toBe(360);
    expect(t.y).toBe(-251);
  });
});
