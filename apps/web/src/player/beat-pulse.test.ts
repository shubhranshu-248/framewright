import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, IDENTITY_TRANSFORM, type ClipView } from "@framewright/engine-wasm";
import { transformAt } from "./keyframes";
import { beatsIn, pulseKeys } from "./beat-pulse";

const clip = (extra: Partial<ClipView> = {}): ClipView => ({ id: "c", media: "m", start: 2 * S, sourceIn: 10 * S, duration: 4 * S, ...extra }) as ClipView;
const beats = [1, 2.5, 3, 3.5, 5, 7].map((s) => s * S);
const at = (keys: ReturnType<typeof pulseKeys>, timelineSecs: number) => transformAt(keys, 10 + (timelineSecs - 2))!;

describe("beat pulse", () => {
  it("kicks on each beat inside the clip and settles back", () => {
    const keys = pulseKeys(clip(), beats, "zoom");
    expect(beatsIn(clip(), beats)).toBe(4);
    expect(at(keys, 2.5).scale).toBe(1060);
    expect(at(keys, 2.5 - 1 / 30).scale).toBe(1000);
    expect(at(keys, 2.75).scale).toBe(1000);
    expect(at(keys, 5).scale).toBe(1060);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!.at).toBeGreaterThan(keys[i - 1]!.at);
    // Keys are at media times inside the clip.
    expect(keys[0]!.at).toBe(10 * S);
    expect(keys[keys.length - 1]!.at).toBeLessThan(14 * S);
  });

  it("rides on the clip's own position and size", () => {
    const keys = pulseKeys(clip({ transform: { ...IDENTITY_TRANSFORM, scale: 500, x: 200 } }), beats, "zoom");
    expect(at(keys, 3).scale).toBe(530);
    expect(at(keys, 3).x).toBe(200);
    const shake = pulseKeys(clip(), beats, "shake", 2);
    expect(at(shake, 3).x).toBe(28);
  });

  it("settles before the next beat when beats come fast", () => {
    const fast = Array.from({ length: 30 }, (_, i) => (2.1 + i * 0.1) * S);
    const keys = pulseKeys(clip(), fast, "drop");
    for (let i = 1; i < keys.length; i++) expect(keys[i]!.at).toBeGreaterThan(keys[i - 1]!.at);
    expect(at(keys, 2.2).y).toBeLessThan(0);
  });

  it("stays within the engine's key limit", () => {
    const many = Array.from({ length: 400 }, (_, i) => Math.round((2.005 + i * 0.0099) * S));
    expect(pulseKeys(clip(), many, "shake").length).toBeLessThanOrEqual(512);
  });
});
