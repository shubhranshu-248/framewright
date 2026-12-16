import { describe, expect, it } from "vitest";
import { MB, MIN_VIDEO_BPS, SIZE_MARGIN, audioBitrate, fitBitrate, longestFit } from "./fit-size";
import { jobLabel } from "../state/render-queue";

describe("fit to a file size", () => {
  it("leaves room for the sound and the container", () => {
    const v = fitBitrate(10 * MB, 60, 192_000)!;
    // 10 MB over 60 s is 1.33 Mb/s; minus 6% and the sound.
    expect(v).toBe(Math.floor((10 * MB * 8 * (1 - SIZE_MARGIN)) / 60 - 192_000));
    expect((v + 192_000) * 60).toBeLessThan(10 * MB * 8);
  });

  it("gives all of it to the picture when there is no sound", () => {
    expect(fitBitrate(10 * MB, 60, 0)!).toBeGreaterThan(fitBitrate(10 * MB, 60, 192_000)!);
  });

  it("refuses sizes that would leave an unwatchable picture", () => {
    expect(fitBitrate(8 * MB, 600, 192_000)).toBeNull();
    expect(fitBitrate(8 * MB, 0, 192_000)).toBeNull();
    expect(fitBitrate(0, 10, 192_000)).toBeNull();
  });

  it("says how long a video fits", () => {
    const secs = longestFit(10 * MB, 192_000);
    expect(fitBitrate(10 * MB, secs * 0.99, 192_000)).toBeGreaterThanOrEqual(MIN_VIDEO_BPS);
    expect(fitBitrate(10 * MB, secs * 1.01, 192_000)).toBeNull();
  });

  it("uses the export's sound bitrates", () => {
    expect(audioBitrate("aac")).toBe(192_000);
    expect(audioBitrate("opus")).toBe(160_000);
  });

  it("names the size in the queue", () => {
    const label = jobLabel({ quality: "high", targetBytes: 25 * MB, format: "mp4-h264", size: { width: 1280, height: 720 }, fileName: "x" }, () => "");
    expect(label).toContain("under 25 MB");
  });
});
