import { describe, expect, it } from "vitest";
import { prompterOffset, prompterProgress, readingSecs, wordCount } from "./teleprompter";

const script = Array.from({ length: 150 }, (_, i) => `word${i}`).join(" ");

describe("teleprompter", () => {
  it("counts words and reading time", () => {
    expect(wordCount("  Hello   there,\nworld ")).toBe(3);
    expect(readingSecs(script, 150)).toBeCloseTo(60);
    expect(readingSecs("", 150)).toBe(0);
  });
  it("holds for a moment, then scrolls at reading speed to the end", () => {
    expect(prompterProgress(script, 150, 1)).toBe(0);
    expect(prompterProgress(script, 150, 32)).toBeCloseTo(0.5);
    expect(prompterProgress(script, 150, 90)).toBe(1);
    expect(prompterProgress("", 150, 10)).toBe(0);
  });
  it("starts on the reading line and ends with the last line there", () => {
    expect(prompterOffset(200, 1000, 0)).toBe(70);
    expect(prompterOffset(200, 1000, 1)).toBe(-930);
  });
});
