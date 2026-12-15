import { describe, expect, it } from "vitest";
import { fillLength } from "./fit-fill";

describe("fit to fill", () => {
  const view = {
    tracks: [
      {
        kind: "video",
        clips: [
          { id: "a", start: 0, duration: 40 },
          { id: "b", start: 60, duration: 20 },
          { id: "c", start: 80, duration: 10 },
          { id: "t", start: 100, duration: 10, title: { text: "x" } },
          { id: "d", start: 130, duration: 10 },
        ],
      },
    ],
  } as never;

  it("fills up to the next clip", () => {
    expect(fillLength(view, "a")).toBe(60);
  });

  it("needs a gap and a next clip, and a real picture", () => {
    expect(fillLength(view, "b")).toBeNull();
    expect(fillLength(view, "d")).toBeNull();
    expect(fillLength(view, "t")).toBeNull();
    expect(fillLength(view, "c")).toBe(20);
  });
});
