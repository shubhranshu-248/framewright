import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { BANDS, FPS, SpectrumBuilder, bandBins, levelsAt, spectrumAt, storeAnalysis, usesVisualiser } from "./spectrum";
import { barCount, resample, visualPreset } from "./visualiser";

const RATE = 16000;
const sine = (hz: number, secs: number, amp = 0.5) => Float32Array.from({ length: Math.round(secs * RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));

function analyse(mono: Float32Array, pieces = 7) {
  const b = new SpectrumBuilder(RATE);
  const step = Math.ceil(mono.length / pieces);
  for (let i = 0; i < mono.length; i += step) b.push(mono.subarray(i, i + step));
  return b.finish();
}

describe("spectrum analysis", () => {
  it("splits 45 Hz to 14 kHz into rising, non-empty bands", () => {
    const bins = bandBins(48000);
    expect(bins).toHaveLength(BANDS);
    for (let i = 0; i < BANDS; i++) {
      expect(bins[i]![1]).toBeGreaterThan(bins[i]![0]);
      if (i) expect(bins[i]![0]).toBeGreaterThanOrEqual(bins[i - 1]![0]);
    }
  });
  it("makes FPS frames a second and lights the band of a tone", () => {
    const a = analyse(sine(1000, 1));
    expect(a.frames).toBeGreaterThanOrEqual(FPS - 1);
    expect(a.frames).toBeLessThanOrEqual(FPS + 1);
    const lv = levelsAt(a, 0.5);
    const peak = lv.indexOf(Math.max(...lv));
    const [lo, hi] = bandBins(RATE)[peak]!;
    expect(lo * (RATE / 2048)).toBeLessThanOrEqual(1000 * 1.1);
    expect(hi * (RATE / 2048)).toBeGreaterThanOrEqual(1000 * 0.9);
    expect(Math.max(...lv)).toBeGreaterThan(0.8);
    // Bands far from the tone stay low.
    expect(lv[0]!).toBeLessThan(0.3);
  });
  it("reads silence as zero, and the bars fall away after a sound stops", () => {
    const mono = new Float32Array(RATE);
    mono.set(sine(200, 0.5), 0);
    const a = analyse(mono);
    const loud = Math.max(...levelsAt(a, 0.45));
    const after = Math.max(...levelsAt(a, 0.5 + 3 / FPS));
    const late = Math.max(...levelsAt(a, 0.9));
    expect(loud).toBeGreaterThan(0.5);
    expect(after).toBeLessThan(loud);
    expect(after).toBeGreaterThan(0);
    expect(late).toBe(0);
    expect(levelsAt(a, 5).every((v) => v === 0)).toBe(true);
  });
});

describe("timeline spectrum", () => {
  const view = (muted = false) =>
    ({
      media: [{ id: "m", fingerprint: "fp-tone", duration: 2 * S, hasAudio: true, hasVideo: false }],
      tracks: [
        { id: "a", kind: "audio", muted, clips: [{ id: "c", media: "m", start: S, sourceIn: 0, duration: S, opacity: 1000, volumeMb: 0 }] },
        { id: "v", kind: "video", clips: [{ id: "t", media: "", start: 0, sourceIn: 0, duration: 4 * S, title: { text: "", visual: "bars" } }] },
      ],
    }) as unknown as ProjectView;
  it("follows the clips heard at each moment", () => {
    storeAnalysis("fp-tone", analyse(sine(500, 1)));
    expect(usesVisualiser(view())).toBe(true);
    expect(Math.max(...spectrumAt(view(), 1.5))).toBeGreaterThan(0.5);
    expect(Math.max(...spectrumAt(view(), 0.5))).toBe(0);
    expect(Math.max(...spectrumAt(view(true), 1.5))).toBe(0);
  });
});

describe("visualiser drawing helpers", () => {
  it("resamples bands to bar counts, keeping the average", () => {
    expect(resample([0, 1, 0, 1], 2)).toEqual([0.5, 0.5]);
    expect(resample([1, 0], 4)).toEqual([1, 1, 0, 0]);
    expect(barCount(100, 32)).toBe(8);
    expect(barCount(2000, 32)).toBe(32);
  });
  it("has presets for every kind", () => {
    for (const k of ["bars", "mirror", "wave", "ring"] as const) {
      const p = visualPreset(k, 16 / 9);
      expect(p.visual).toBe(k);
      expect(p.shapeW).toBeGreaterThan(0);
    }
  });
});
