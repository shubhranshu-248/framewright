import { describe, expect, it } from "vitest";
import { dragReadout, signedTime } from "./readout";

describe("drag readout", () => {
  it("writes signed seconds and frames", () => {
    expect(signedTime(1.5, 30)).toBe("+1:15");
    expect(signedTime(-2, 25)).toBe("−2:00");
    expect(signedTime(0, 30)).toBe("±0:00");
    expect(signedTime(75.1, 30)).toBe("+1:15:03");
  });
  it("says the shift and new start for a move, the edge change and length for a trim", () => {
    expect(dragReadout("move", { start: 2, end: 6 }, { start: 3, end: 7 }, 30, 1)).toEqual({ text: "+1:00  at 00:00:03:00", at: "start" });
    expect(dragReadout("tail", { start: 2, end: 6 }, { start: 2, end: 4 }, 30, 1)).toEqual({ text: "−2:00  length 00:00:02:00", at: "end" });
    expect(dragReadout("head", { start: 2, end: 6 }, { start: 1, end: 6 }, 30, 1)?.at).toBe("start");
    expect(dragReadout("slip", { start: 2, end: 6 }, { start: 2, end: 6 }, 30, 1)).toBeUndefined();
  });
});
