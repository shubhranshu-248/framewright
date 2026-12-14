import { describe, expect, it } from "vitest";
import { cornerTransform, pickMime } from "./screen-record";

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
