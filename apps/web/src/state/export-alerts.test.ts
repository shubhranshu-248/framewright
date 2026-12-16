import { describe, expect, it } from "vitest";
import type { QueueJob } from "./render-queue";
import { exportTitle, newlyFinished } from "./export-alerts";

const job = (id: number, state: Record<string, unknown>) => ({ id, name: `cut ${id}.mp4`, label: "", settings: {}, handle: null, ...state }) as unknown as QueueJob;

describe("export alerts", () => {
  it("shows the running job's progress in the title", () => {
    expect(exportTitle([], "Framewright")).toBe("Framewright");
    expect(exportTitle([job(1, { state: "running", progress: 0.427, note: "", started: 0 })], "Framewright")).toBe("42% Exporting · Framewright");
    expect(exportTitle([job(1, { state: "running", progress: 0.5, note: "", started: 0 }), job(2, { state: "queued" }), job(3, { state: "queued" })], "F")).toBe("50% Exporting (+2) · F");
  });

  it("finds the jobs that just ended", () => {
    const before = [job(1, { state: "running", progress: 1, note: "", started: 0 }), job(2, { state: "done" })];
    const after = [job(1, { state: "done" }), job(2, { state: "done" })];
    expect(newlyFinished(before, after).map((j) => j.id)).toEqual([1]);
    expect(newlyFinished(after, after)).toEqual([]);
  });
});
