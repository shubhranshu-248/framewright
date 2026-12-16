import { describe, expect, it } from "vitest";
import type { TranscriptLine } from "./transcript";
import { paragraphs, stamp, transcriptFileName, transcriptText } from "./transcript-export";

function line(start: number, text: string, each = 0.3): TranscriptLine {
  const words = text.split(" ").map((t, i) => ({ clip: `c${start}`, text: t, start: start + i * each, end: start + (i + 1) * each, filler: false, estimated: false }));
  return { clip: `c${start}`, start, words };
}

describe("transcript export", () => {
  it("writes times rounded down", () => {
    expect(stamp(65.9)).toBe("1:05");
    expect(stamp(3725)).toBe("1:02:05");
    expect(stamp(-1)).toBe("0:00");
  });

  it("joins captions into paragraphs at long pauses", () => {
    const lines = [line(0, "Hello there"), line(0.8, "and welcome."), line(5, "Today we cook."), line(65.2, "Next part")];
    expect(paragraphs(lines).map((p) => [p.start, p.text])).toEqual([
      [0, "Hello there and welcome."],
      [5, "Today we cook."],
      [65.2, "Next part"],
    ]);
    expect(transcriptText(lines, false)).toBe("Hello there and welcome.\n\nToday we cook.\n\nNext part\n");
    expect(transcriptText(lines, true)).toBe("[0:00] Hello there and welcome.\n\n[0:05] Today we cook.\n\n[1:05] Next part\n");
  });

  it("is empty without words, and names the file after the project", () => {
    expect(transcriptText([], true)).toBe("");
    expect(transcriptFileName("Trip: day/1")).toBe("Trip day 1 transcript.txt");
  });
});
