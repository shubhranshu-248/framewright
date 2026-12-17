import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { closeGapPlan, closeGapsPlan, gapAt, gapStillThere } from "./gaps";

const c = (id: string, start: number, duration: number) => ({ id, start, duration }) as ClipView;

describe("close gaps", () => {
  it("packs clips from zero and lists only the ones that move", () => {
    expect(closeGapsPlan({ id: "t", clips: [c("b", 10, 5), c("a", 0, 4), c("d", 30, 1)] })).toEqual([
      { clip: "b", track: "t", start: 4 },
      { clip: "d", track: "t", start: 9 },
    ]);
    expect(closeGapsPlan({ id: "t", clips: [c("a", 0, 4), c("b", 4, 2)] })).toEqual([]);
  });
});

describe("single gaps", () => {
  const c = (id: string, start: number, duration: number) => ({ id, start, duration }) as never;
  const track = { id: "V1", clips: [c("b", 50, 10), c("a", 10, 20), c("d", 90, 5)] };

  it("finds the gap under a time, including before the first clip", () => {
    expect(gapAt(track, 5)).toEqual({ track: "V1", from: 0, to: 10 });
    expect(gapAt(track, 30)).toEqual({ track: "V1", from: 30, to: 50 });
    expect(gapAt(track, 70)).toEqual({ track: "V1", from: 60, to: 90 });
  });

  it("finds nothing on a clip or after the last one", () => {
    expect(gapAt(track, 15)).toBeNull();
    expect(gapAt(track, 95)).toBeNull();
    expect(gapAt(track, 400)).toBeNull();
    expect(gapAt({ id: "V2", clips: [] }, 3)).toBeNull();
  });

  it("closes a gap by moving only the later clips on its track", () => {
    expect(closeGapPlan(track, { track: "V1", from: 30, to: 50 })).toEqual([
      { clip: "b", track: "V1", start: 30 },
      { clip: "d", track: "V1", start: 70 },
    ]);
  });

  it("notices when an edit changed the gap", () => {
    const gap = { track: "V1", from: 30, to: 50 };
    expect(gapStillThere([track], gap)).toBe(true);
    expect(gapStillThere([{ id: "V1", clips: [c("a", 10, 25), c("b", 50, 10)] }], gap)).toBe(false);
    expect(gapStillThere([], gap)).toBe(false);
  });
});
