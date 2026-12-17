import { describe, expect, it } from "vitest";
import { STILL_SECONDS, isImageFile, setStillSeconds, stillSeconds, stillSize } from "./stills";

describe("still pictures", () => {
  it("recognises pictures by type or name", () => {
    expect(isImageFile({ name: "a.png", type: "" })).toBe(true);
    expect(isImageFile({ name: "photo.JPEG", type: "" })).toBe(true);
    expect(isImageFile({ name: "x", type: "image/webp" })).toBe(true);
    expect(isImageFile({ name: "clip.mp4", type: "video/mp4" })).toBe(false);
  });

  it("keeps small pictures as they are and fits big ones into 4K, with even sizes", () => {
    expect(stillSize(800, 600)).toEqual([800, 600]);
    expect(stillSize(801, 601)).toEqual([802, 602]);
    expect(stillSize(8000, 6000)).toEqual([2880, 2160]);
    expect(stillSize(12000, 1000)).toEqual([3840, 320]);
  });
});

describe("photo length", () => {
  it("keeps a chosen length and ignores odd values", () => {
    localStorage.removeItem("fw.stillSecs");
    expect(stillSeconds()).toBe(STILL_SECONDS);
    setStillSeconds(3);
    expect(stillSeconds()).toBe(3);
    localStorage.setItem("fw.stillSecs", "7.5");
    expect(stillSeconds()).toBe(STILL_SECONDS);
    localStorage.removeItem("fw.stillSecs");
  });
});
