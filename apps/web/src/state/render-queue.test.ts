import { describe, expect, it } from "vitest";
import { jobLabel, nextJob, type QueueJob } from "./render-queue";

const job = (id: number, state: QueueJob["state"]): QueueJob =>
  ({ id, name: `j${id}`, label: "", settings: { quality: "high", format: "mp4-h264", size: { width: 1920, height: 1080 }, fileName: "x" }, handle: null, state }) as QueueJob;

describe("render queue", () => {
  it("runs the first waiting job, one at a time", () => {
    expect(nextJob([job(1, "done"), job(2, "queued"), job(3, "queued")])?.id).toBe(2);
    expect(nextJob([job(1, "running"), job(2, "queued")])).toBeNull();
    expect(nextJob([job(1, "failed"), job(2, "cancelled")])).toBeNull();
  });

  it("describes a job", () => {
    const tc = (s: number) => `${s}s`;
    expect(jobLabel({ quality: "high", format: "mp4-h264", size: { width: 1080, height: 1920 }, fileName: "x", range: { from: 5, to: 20 } }, tc)).toBe("MP4, H.264, 1080×1920, 5s to 20s");
    expect(jobLabel({ quality: "high", format: "wav", size: { width: 1920, height: 1080 }, fileName: "x" }, tc)).toBe("Sound only, WAV");
    expect(jobLabel({ quality: "high", format: "mp4-h264", size: { width: 1920, height: 1080 }, fileName: "x", burnIn: { label: "x" } }, tc)).toBe("MP4, H.264, 1920×1080, timecode burned in");
    expect(jobLabel({ quality: "high", format: "wav", size: { width: 1920, height: 1080 }, fileName: "x", burnIn: { label: "x" } }, tc)).toBe("Sound only, WAV");
  });
});
