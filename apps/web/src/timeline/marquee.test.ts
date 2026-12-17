import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { RULER_H, ROW_H, ROW_GAP } from "./layout";
import { boxSelection, clipsInBox } from "./marquee";

const clip = (id: string, start: number, dur: number) =>
  ({ id, media: "m", start: start * S, sourceIn: 0, duration: dur * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }) as const;

const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("b", 5, 3), clip("a", 0, 5)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("x", 0, 12)] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("c", 6, 1)] },
  ],
};
const vp = { pxPerSec: 100, scroll: 0 };
// Rows top to bottom: V2, V1, A1.
const mid = (i: number) => RULER_H + i * (ROW_H + ROW_GAP) + ROW_H / 2;

describe("box select", () => {
  it("picks every clip the box touches, row by row in time order", () => {
    expect(clipsInBox(view, vp, { x0: 50, y0: mid(1), x1: 750, y1: mid(0) })).toEqual(["c", "a", "b"]);
    expect(clipsInBox(view, vp, { x0: 450, y0: mid(1), x1: 460, y1: mid(2) })).toEqual(["a", "x"]);
  });
  it("leaves out clips outside the box in time", () => {
    expect(clipsInBox(view, vp, { x0: 0, y0: mid(1), x1: 499, y1: mid(1) + 1 })).toEqual(["a"]);
    expect(clipsInBox(view, vp, { x0: 900, y0: mid(0), x1: 1000, y1: mid(1) })).toEqual([]);
  });
  it("skips locked tracks", () => {
    const locked = { ...view, tracks: view.tracks.map((t) => (t.id === "a1" ? { ...t, locked: true } : t)) };
    expect(clipsInBox(locked, vp, { x0: 0, y0: mid(1), x1: 100, y1: mid(2) })).toEqual(["a"]);
  });
  it("adds to the earlier selection only with a modifier", () => {
    expect(boxSelection(["q"], ["a", "q"], false)).toEqual(["a", "q"]);
    expect(boxSelection(["q"], ["a", "q"], true)).toEqual(["q", "a"]);
  });
});
