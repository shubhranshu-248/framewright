import { describe, expect, it } from "vitest";
import { formatInfo, outputSize, withExtension } from "./formats";

describe("export formats", () => {
  it("scales the frame by its shorter side and keeps both sides even", () => {
    expect(outputSize({ width: 1920, height: 1080 }, "project")).toEqual({ width: 1920, height: 1080 });
    expect(outputSize({ width: 1920, height: 1080 }, "720")).toEqual({ width: 1280, height: 720 });
    expect(outputSize({ width: 1920, height: 1080 }, "2160")).toEqual({ width: 3840, height: 2160 });
    expect(outputSize({ width: 1080, height: 1920 }, "720")).toEqual({ width: 720, height: 1280 });
    expect(outputSize({ width: 1000, height: 1000 }, "480")).toEqual({ width: 480, height: 480 });
    expect(outputSize({ width: 2048, height: 858 }, "720").width % 2).toBe(0);
  });
  it("names files for the format", () => {
    expect(withExtension("Trip", "webm-vp9")).toBe("Trip.webm");
    expect(withExtension("Trip.mp4", "wav")).toBe("Trip.wav");
    expect(withExtension("v1.2 final", "mp4-hevc")).toBe("v1.2 final.mp4");
    expect(formatInfo("wav").video).toBeNull();
  });
});
