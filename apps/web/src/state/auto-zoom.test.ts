import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, IDENTITY_TRANSFORM, flicksToSeconds } from "@framewright/engine-wasm";
import { AUTO_ZOOM, activityBetween, planZooms, zoomKeys, zoomOn, type Activity } from "./auto-zoom";
import { sourceUv } from "../player/compositor";

const act = (t: number, cx: number, cy: number, share = 0.02): Activity => ({ t, cx, cy, share });

describe("auto zoom", () => {
  it("finds where two frames differ", () => {
    const w = 20;
    const h = 10;
    const a = new Uint8Array(w * h);
    const b = a.slice();
    for (let y = 6; y < 9; y++) for (let x = 14; x < 18; x++) b[y * w + x] = 200;
    const got = activityBetween(a, b, w, h, 3)!;
    expect(got.share).toBeCloseTo(12 / 200);
    expect(got.cx).toBeCloseTo(16 / 20);
    expect(got.cy).toBeCloseTo(7.5 / 10);
    expect(activityBetween(a, a, w, h, 3)).toBeNull();
  });

  it("zooms where focused changes keep happening, and not on whole-screen changes", () => {
    const samples = [act(1, 0.8, 0.2), act(1.5, 0.82, 0.22), act(2, 0.8, 0.2), act(2.5, 0.81, 0.21), null, act(6, 0.5, 0.5, 0.9)];
    const spans = planZooms(samples);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.from).toBe(1);
    expect(spans[0]!.to).toBeCloseTo(3.7);
    expect(spans[0]!.cx).toBeCloseTo(0.8075);
  });

  it("starts a new zoom when the action moves elsewhere, and skips blips", () => {
    const spans = planZooms([act(1, 0.2, 0.2), act(1.5, 0.2, 0.2), act(2, 0.2, 0.2), act(3, 0.8, 0.8), act(3.5, 0.8, 0.8), act(4, 0.8, 0.8), act(9, 0.5, 0.5)]);
    expect(spans.map((s) => [s.from, +s.to.toFixed(2)])).toEqual([
      [1, 3],
      [3, 5.2],
    ]);
  });

  it("puts the spot in the middle of the frame without showing an edge", () => {
    const t = zoomOn(IDENTITY_TRANSFORM, 0.6, 0.55);
    const uv = sourceUv([0.5, 0.5], t, [1920, 1080])!;
    expect(uv[0]).toBeCloseTo(0.6, 2);
    expect(uv[1]).toBeCloseTo(0.55, 2);
    // A corner spot stops at the edge.
    const corner = zoomOn(IDENTITY_TRANSFORM, 1, 0);
    expect(sourceUv([1, 0], corner, [1920, 1080])![0]).toBeLessThanOrEqual(1.0001);
    expect(sourceUv([0, 1], corner, [1920, 1080])![0]).toBeGreaterThanOrEqual(-0.0001);
    expect(corner.scale).toBe(AUTO_ZOOM);
  });

  it("writes glide in, hold and glide out keys in media time", () => {
    const clip = { sourceIn: 10 * S, duration: 20 * S, speed: 1000 };
    const keys = zoomKeys(clip, [{ from: 12, to: 15, cx: 0.7, cy: 0.3 }]);
    expect(keys.map((k) => +flicksToSeconds(k.at).toFixed(2))).toEqual([11.55, 12, 15, 15.45]);
    expect(keys[0]!.transform).toEqual(IDENTITY_TRANSFORM);
    expect(keys[1]!.transform.scale).toBe(AUTO_ZOOM);
    expect(keys[1]!.ease).toBe("hold");
    expect(keys[3]!.transform).toEqual(IDENTITY_TRANSFORM);
  });

  it("keeps keys inside the clip", () => {
    const clip = { sourceIn: 0, duration: 4 * S, speed: 1000 };
    const keys = zoomKeys(clip, [{ from: 0, to: 6, cx: 0.5, cy: 0.5 }]);
    for (const k of keys) expect(flicksToSeconds(k.at)).toBeLessThanOrEqual(4);
    expect(flicksToSeconds(keys[0]!.at)).toBe(0);
  });
});
