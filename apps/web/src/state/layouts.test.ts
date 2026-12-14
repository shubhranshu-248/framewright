import { describe, expect, it } from "vitest";
import { cellOf, cellTransform, layoutClips, layoutGrid } from "./layouts";

describe("layouts", () => {
  it("picks columns and rows", () => {
    expect(layoutGrid("side", 3)).toEqual({ cols: 3, rows: 1 });
    expect(layoutGrid("stack", 2)).toEqual({ cols: 1, rows: 2 });
    expect(layoutGrid("grid", 4)).toEqual({ cols: 2, rows: 2 });
    expect(layoutGrid("grid", 5)).toEqual({ cols: 3, rows: 2 });
  });

  it("matches the split-screen halves for two frame-shaped clips", () => {
    const left = cellTransform(0, 0, 2, 1, 16 / 9, 16 / 9);
    expect(left).toMatchObject({ x: -250, y: 0, scale: 1000, cropLeft: 250, cropRight: 250, cropTop: 0, cropBottom: 0 });
    const bottom = cellTransform(0, 1, 1, 2, 16 / 9, 16 / 9);
    expect(bottom).toMatchObject({ x: 0, y: -250, scale: 1000, cropTop: 250, cropBottom: 250 });
  });

  it("centres a short last row", () => {
    expect(cellOf(2, 3, 2)).toEqual({ col: 0.5, row: 1 });
    expect(cellOf(3, 4, 2)).toEqual({ col: 1, row: 1 });
    expect(cellTransform(0.5, 1, 2, 2, 16 / 9, 16 / 9)).toMatchObject({ x: 0, y: -250 });
  });

  it("fills a quarter of the frame in a 2 x 2 grid", () => {
    const t = cellTransform(1, 0, 2, 2, 16 / 9, 16 / 9);
    expect(t).toMatchObject({ x: 250, y: 250, scale: 500, cropLeft: 0, cropTop: 0 });
  });

  it("covers a cell with a vertical clip without squashing it", () => {
    // A 9:16 phone clip in the left half of a 16:9 frame.
    const t = cellTransform(0, 0, 2, 1, 16 / 9, 9 / 16);
    const fw = (9 / 16) / (16 / 9);
    const s = t.scale / 1000;
    // Its visible width is the cell's width, its full height covers the frame.
    expect(s * fw * (1 - (2 * t.cropLeft) / 1000)).toBeCloseTo(0.5, 2);
    expect(s * (1 - (2 * t.cropTop) / 1000)).toBeGreaterThanOrEqual(0.999);
  });

  it("uses only selected picture clips on unlocked video tracks, in time order", () => {
    const clip = (id: string, start: number, media = "m") => ({ id, start, duration: 10, media }) as never;
    const view = {
      media: [
        { id: "m", hasVideo: true },
        { id: "song", hasVideo: false },
      ],
      tracks: [
        { kind: "video", clips: [clip("b", 50), clip("a", 0)] },
        { kind: "video", clips: [clip("c", 0)] },
        { kind: "audio", clips: [clip("s", 0, "song")] },
      ],
    } as never;
    expect(layoutClips(view, ["b", "c", "a"])!.map((c) => c.id)).toEqual(["a", "c", "b"]);
    expect(layoutClips(view, ["a"])).toBeNull();
    expect(layoutClips(view, ["a", "s"])).toBeNull();
  });
});
