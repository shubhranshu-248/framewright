import { describe, expect, it } from "vitest";
import { parseGoTo } from "./go-to-time";

const at = (t: string, cur = 10) => parseGoTo(t, 30, 1, cur);

describe("go to time", () => {
  it("reads seconds, minutes and frames", () => {
    expect(at("90")).toBe(90);
    expect(at("1.5s")).toBe(1.5);
    expect(at("2m")).toBe(120);
    expect(at("15f")).toBe(0.5);
  });

  it("reads clock forms and full timecode", () => {
    expect(at("1:30")).toBe(90);
    expect(at("1:02:03")).toBe(3723);
    expect(at("00:00:02:15")).toBe(2.5);
    expect(at("00;00;02;15")).toBe(2.5);
  });

  it("moves from the playhead with + and -", () => {
    expect(at("+2")).toBe(12);
    expect(at("-30f")).toBe(9);
    expect(at("-1m")).toBe(0);
  });

  it("uses the nominal rate for 29.97 timecode", () => {
    expect(parseGoTo("00:00:01:00", 30000, 1001, 0)).toBeCloseTo(30 / (30000 / 1001), 9);
  });

  it("refuses what it can't read", () => {
    for (const t of ["", "abc", "1:75", "00:00:01:30", "1::2", "5x"]) expect(at(t)).toBeNull();
  });
});
