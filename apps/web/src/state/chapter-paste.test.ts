import { describe, expect, it } from "vitest";
import { newChapters, parseChapters, parseTime } from "./chapter-paste";

describe("pasted chapters", () => {
  it("reads times", () => {
    expect(parseTime("00:00")).toBe(0);
    expect(parseTime("1:05")).toBe(65);
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("0:02.5")).toBe(2.5);
  });
  it("reads a YouTube description and other common shapes", () => {
    const text = [
      "Thanks for watching!",
      "00:00 Intro",
      "01:05 - Setup",
      "[2:30] The build",
      "• 3:10 | Testing",
      "Wrap up - 1:02:03",
      "4:00-4:30 Demo",
      "00:00 Intro",
      "",
    ].join("\n");
    const { chapters, skipped } = parseChapters(text);
    expect(skipped).toBe(1);
    expect(chapters).toEqual([
      { at: 0, name: "Intro" },
      { at: 65, name: "Setup" },
      { at: 150, name: "The build" },
      { at: 190, name: "Testing" },
      { at: 240, name: "Demo", end: 270 },
      { at: 3723, name: "Wrap up" },
    ]);
  });
  it("names a bare time and leaves out existing markers", () => {
    expect(parseChapters("0:10").chapters).toEqual([{ at: 10, name: "Chapter 1" }]);
    const fresh = newChapters([{ at: 0, name: "Intro" }, { at: 5, name: "B" }], [{ id: "k", at: 0, name: "intro" }]);
    expect(fresh).toEqual([{ at: 5, name: "B" }]);
  });
});
