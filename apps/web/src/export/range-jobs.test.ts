import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { fileSafe, rangeMarkerJobs } from "./range-jobs";

const r = (at: number, len: number, name: string) => ({ id: name + at, at: at * S, name, ...(len ? { length: len * S } : {}) });

describe("range marker exports", () => {
  it("makes one job per range marker, cut at the end", () => {
    const jobs = rangeMarkerJobs([r(0, 5, "Intro"), r(3, 0, "point"), r(8, 10, "Demo"), r(30, 4, "Late")], 12);
    expect(jobs).toEqual([
      { from: 0, to: 5, name: "Intro" },
      { from: 8, to: 12, name: "Demo" },
    ]);
  });
  it("keeps file names apart and safe", () => {
    const jobs = rangeMarkerJobs([r(0, 1, "Clip: a/b?"), r(2, 1, "clip- a-b"), r(4, 1, "  ")], 10);
    expect(jobs.map((j) => j.name)).toEqual(["Clip- a-b", "clip- a-b 2", "Range 3"]);
    expect(fileSafe("..hidden.")).toBe("hidden");
  });
});
