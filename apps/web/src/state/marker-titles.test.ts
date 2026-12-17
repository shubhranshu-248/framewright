import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { chapterCues, chapterStyle } from "./marker-titles";

const m = (at: number, name: string, length = 0) => ({ id: name + at, at: at * S, name, ...(length ? { length: length * S } : {}) });

describe("chapter titles from markers", () => {
  it("makes one title per named marker without overlaps", () => {
    const cues = chapterCues([m(10, "Setup"), m(0, "Intro"), m(2, ""), m(12, "Demo", 6), m(30, "Late")], 20).map((c) => [c.start / S, c.duration / S, c.text]);
    expect(cues).toEqual([
      [0, 4, "Intro"],
      [10, 2, "Setup"],
      [12, 6, "Demo"],
    ]);
  });
  it("has two looks", () => {
    expect(chapterStyle("lower").align).toBe("left");
    expect(chapterStyle("card").size).toBeGreaterThan(chapterStyle("lower").size);
  });
});
