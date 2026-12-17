import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { isThroughEdit, throughEditAfter, throughEditNear } from "./through-edit";

const c = (id: string, start: number, duration: number, sourceIn: number, extra = {}) => ({ id, media: "m", start, duration, sourceIn, ...extra });

describe("through edits", () => {
  it("knows a cut that changed nothing", () => {
    expect(isThroughEdit(c("a", 0, 100, 50), c("b", 100, 40, 150))).toBe(true);
    expect(isThroughEdit(c("a", 0, 100, 50, { speed: 2000 }), c("b", 100, 40, 250, { speed: 2000 }))).toBe(true);
  });

  it("refuses jumps, gaps, other files, speeds and directions", () => {
    expect(isThroughEdit(c("a", 0, 100, 50), c("b", 100, 40, 151))).toBe(false);
    expect(isThroughEdit(c("a", 0, 100, 50), c("b", 101, 40, 150))).toBe(false);
    expect(isThroughEdit(c("a", 0, 100, 50), { ...c("b", 100, 40, 150), media: "n" })).toBe(false);
    expect(isThroughEdit(c("a", 0, 100, 50), c("b", 100, 40, 150, { speed: 2000 }))).toBe(false);
    expect(isThroughEdit(c("a", 0, 100, 50), c("b", 100, 40, 150, { reversed: true }))).toBe(false);
    expect(isThroughEdit(c("a", 0, 100, 50, { title: {} }), c("b", 100, 40, 150, { title: {} }))).toBe(false);
  });

  it("stays exact for long clips at high speed", () => {
    const hour = 3600 * 705_600_000;
    expect(isThroughEdit(c("a", 0, hour + 7, 0, { speed: 9999 }), c("b", hour + 7, 10, Number((BigInt(hour + 7) * 9999n) / 1000n), { speed: 9999 }))).toBe(true);
  });

  it("finds the through edit after a clip and near the playhead", () => {
    const view = {
      tracks: [
        { id: "V1", kind: "video", clips: [c("a", 0, 100, 0), c("b", 100, 50, 100), c("d", 150, 50, 900)] },
        { id: "V2", kind: "video", locked: true, clips: [c("l", 0, 100, 0), c("m", 100, 50, 100)] },
      ],
    } as unknown as ProjectView;
    expect(throughEditAfter(view, "a")?.id).toBe("b");
    expect(throughEditAfter(view, "b")).toBeNull();
    expect(throughEditAfter(view, "l")).toBeNull();
    expect(throughEditNear(view, 103, 10)?.id).toBe("a");
    expect(throughEditNear(view, 150, 10)).toBeNull();
  });
});
