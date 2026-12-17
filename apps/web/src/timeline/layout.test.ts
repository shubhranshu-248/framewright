import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { RULER_H, ROW_H, ROW_GAP, fits, hitTest, rowAt, rows, rulerStep, snapShift, snapTargets, toFrame, zoomAt } from "./layout";
import { formatRulerLabel } from "./draw";

const clip = (id: string, media: string, start: number, dur: number) =>
  ({ id, media, start: start * S, sourceIn: 0, duration: dur * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }) as const;

const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("a", "m1", 0, 5), clip("b", "m2", 5, 3)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("x", "m3", 0, 12)] },
    { id: "v2", kind: "video", name: "V2", clips: [clip("c", "m4", 6, 1)] },
  ],
};
const vp = { pxPerSec: 100, scroll: 0 };
const rowY = (i: number) => RULER_H + i * (ROW_H + ROW_GAP) + ROW_H / 2;

describe("timeline layout", () => {
  it("stacks video upward (V2 on top) and audio under it", () => {
    expect(rows(view).map((r) => r.track.name)).toEqual(["V2", "V1", "A1"]);
  });
  it("finds clips, their trim edges, lanes and the ruler", () => {
    expect(hitTest(view, vp, 50, 5)).toEqual({ kind: "ruler" });
    expect(hitTest(view, vp, 650, rowY(0))).toMatchObject({ kind: "clip", part: "body", clip: { id: "c" } });
    expect(hitTest(view, vp, 602, rowY(0))).toMatchObject({ part: "head" });
    expect(hitTest(view, vp, 698, rowY(0))).toMatchObject({ part: "tail" });
    expect(hitTest(view, vp, 250, rowY(0))).toMatchObject({ kind: "lane", track: { id: "v2" } });
    expect(hitTest(view, vp, 250, rowY(1))).toMatchObject({ kind: "clip", clip: { id: "a" } });
    expect(hitTest(view, { pxPerSec: 100, scroll: 5 }, 3, rowY(1))).toMatchObject({ clip: { id: "b" }, part: "head" });
  });
  it("clamps the row under the pointer", () => {
    expect(rowAt(view, -50)!.track.id).toBe("v2");
    expect(rowAt(view, 9999)!.track.id).toBe("a1");
  });
  it("snaps to the nearest edge within 8 px", () => {
    const targets = snapTargets(view, 2.5, "c");
    expect(targets).toContain(2.5);
    expect(targets).not.toContain(6);
    expect(snapShift([4.95], targets, 100)).toBeCloseTo(0.05);
    expect(snapShift([4.5], targets, 100)).toBe(0);
    // The closest of several edges wins.
    expect(snapShift([2.46, 7.99], targets, 100)).toBeCloseTo(0.01);
  });
  it("snaps to markers too", () => {
    const withMarker = { ...view, markers: [{ id: "m", at: 3.25 * 705_600_000, name: "Drop" }] };
    expect(snapTargets(withMarker, 0, "c")).toContain(3.25);
  });
  it("refuses overlaps and negative time, allows touching", () => {
    const v1 = view.tracks[0]!;
    expect(fits(v1, "b", 4, 7)).toBe(false);
    expect(fits(v1, "b", 8, 9)).toBe(true);
    expect(fits(v1, "b", 5, 8)).toBe(true);
    expect(fits(v1, "a", -1, 1)).toBe(false);
  });
  it("rounds to frames, picks ruler steps, zooms around the pointer", () => {
    expect(toFrame(view, 1.01)).toBeCloseTo(1);
    expect(toFrame(view, 1.02)).toBeCloseTo(31 / 30);
    expect(rulerStep(view, 24)).toBe(5);
    expect(rulerStep(view, 2400)).toBeCloseTo(1 / 30);
    expect(rulerStep(view, 1000)).toBeCloseTo(1 / 6);
    const z = zoomAt({ pxPerSec: 100, scroll: 2 }, 2, 300);
    expect(z.pxPerSec).toBe(200);
    expect(z.scroll + 300 / z.pxPerSec).toBeCloseTo(5);
    expect(zoomAt({ pxPerSec: 100, scroll: 0 }, 1e6, 0).pxPerSec).toBe(2400);
  });
  it("labels the ruler in seconds, minutes and frames", () => {
    expect(formatRulerLabel(5, 5, 30)).toBe("5s");
    expect(formatRulerLabel(65, 5, 30)).toBe("1:05");
    expect(formatRulerLabel(2 + 10 / 30, 1 / 6, 30)).toBe("2:10");
  });
});

describe("ruler drag snapping", () => {
  it("sticks the playhead to a cut within reach, unless free", async () => {
    const { scrubSnap } = await import("./layout");
    expect(scrubSnap(4.05, [0, 4, 8], 100)).toBe(4);
    expect(scrubSnap(4.2, [0, 4, 8], 100)).toBe(4.2);
    expect(scrubSnap(4.05, [0, 4, 8], 100, true)).toBe(4.05);
    expect(scrubSnap(4.05, [], 100)).toBe(4.05);
    expect(scrubSnap(-1, [], 100)).toBe(0);
  });
});
