import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { DUCK_DEFAULTS, clipSpans, duckKeys, loudSpans, mergeSpans } from "./duck";

const S = 705_600_000;
const clip = (start: number, dur: number, sourceIn = 0, extra: Partial<ClipView> = {}): ClipView =>
  ({ id: "c", media: "m", start: start * S, sourceIn: sourceIn * S, duration: dur * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra }) as ClipView;

describe("auto ducking", () => {
  it("finds loud spans and bridges short pauses", () => {
    const p = new Uint8Array(100); // 10 per second
    p.fill(50, 10, 20); // 1.0-2.0 s
    p.fill(50, 25, 30); // 2.5-3.0 s (0.5 s pause: bridged)
    p.fill(50, 60, 70); // 6.0-7.0 s
    expect(loudSpans(p, 10, { threshold: 4, bridge: 0.8 })).toEqual([
      [1, 3],
      [6, 7],
    ]);
  });

  it("merges overlapping spans", () => {
    expect(mergeSpans([[5, 6], [1, 2], [1.5, 3]], 0)).toEqual([
      [1, 3],
      [5, 6],
    ]);
  });

  it("maps a voice clip's spans onto the timeline", () => {
    const p = new Uint8Array(100);
    p.fill(50, 30, 50); // 3-5 s in the file
    // Clip shows file 2..7 s at timeline 10..15.
    expect(clipSpans(clip(10, 5, 2), p, 10, DUCK_DEFAULTS)).toEqual([[11, 13]]);
    expect(clipSpans(clip(10, 5, 2, { freeze: true }), p, 10, DUCK_DEFAULTS)).toEqual([]);
  });

  it("dips the music under speech with ramps, at the clip's own volume", () => {
    const music = clip(0, 20, 30, { volumeMb: -300 });
    const keys = duckKeys(music, [[5, 8]], DUCK_DEFAULTS);
    expect(keys.map((k) => [k.at / S, k.value])).toEqual([
      [34.75, -300],
      [35, -1500],
      [38, -1500],
      [38.6, -300],
    ]);
  });

  it("starts ducked when speech is already going at the clip's start, and leaves silent clips alone", () => {
    const music = clip(10, 10);
    const keys = duckKeys(music, [[8, 12]], DUCK_DEFAULTS);
    expect(keys[0]).toEqual({ at: 0, value: -1200 });
    expect(keys[keys.length - 1]!.value).toBe(0);
    expect(duckKeys(music, [[30, 31]], DUCK_DEFAULTS)).toEqual([]);
  });
});
