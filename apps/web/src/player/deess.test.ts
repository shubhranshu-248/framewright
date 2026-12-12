import { describe, expect, it } from "vitest";
import { DEESS, DeEsser, LIMIT_CEILING, deEss, limiterCurve, roomImpulse } from "./deess";

const RATE = 48000;
const sine = (hz: number, secs: number, amp = 0.5) => Float32Array.from({ length: Math.round(RATE * secs) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
const rms = (a: Float32Array, from = 0) => {
  let s = 0;
  for (let i = from; i < a.length; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / (a.length - from));
};
const db = (x: number) => 20 * Math.log10(x);

describe("de-esser", () => {
  it("leaves a voice-range tone alone", () => {
    const x = sine(800, 0.5);
    const y = x.slice();
    deEss([y], RATE);
    expect(Math.abs(db(rms(y, 4800) / rms(x, 4800)))).toBeLessThan(0.3);
  });

  it("turns a sharp 7 kHz hiss down", () => {
    const x = sine(7000, 0.5, 0.3);
    const y = x.slice();
    deEss([y], RATE);
    expect(db(rms(y, 4800) / rms(x, 4800))).toBeLessThan(-4);
  });

  it("only tames the hiss when it rides over a louder voice tone", () => {
    const voice = sine(300, 0.5, 0.6);
    const hiss = sine(7000, 0.5, 0.05);
    const mix = voice.map((v, i) => v + hiss[i]!);
    const y = mix.slice();
    deEss([y], RATE);
    expect(Math.abs(db(rms(y, 4800) / rms(mix, 4800)))).toBeLessThan(0.3);
  });

  it("is exact when it does nothing, and never touches near-silence", () => {
    const d = new DeEsser(RATE, DEESS.splitHz, DEESS.share, DEESS.floorGain, DEESS.minLevel);
    const frame = [0.001, -0.001];
    for (let i = 0; i < 1000; i++) {
      const v = Math.sin(i * 1.3) * 0.001;
      frame[0] = v;
      frame[1] = -v;
      expect(d.step(frame)).toBeCloseTo(1, 6);
      expect(frame[0]).toBeCloseTo(v, 9);
      expect(frame[1]).toBeCloseTo(-v, 9);
    }
  });

  it("treats stereo channels together", () => {
    const l = sine(7000, 0.3, 0.3);
    const r = sine(7000, 0.3, 0.3);
    deEss([l, r], RATE);
    expect(rms(l, 4800)).toBeCloseTo(rms(r, 4800), 6);
  });
});

describe("reverb room", () => {
  it("is stereo, starts after a short gap, decays, and is the same every time", () => {
    const [l, r] = roomImpulse(RATE);
    expect(l.length).toBe(Math.round(RATE * 1.6));
    expect(l[100]).toBe(0);
    const early = rms(l.subarray(1000, 6000));
    const late = rms(l.subarray(60000, 65000));
    expect(late).toBeLessThan(early / 20);
    expect(Array.from(l.subarray(2000, 2010))).not.toEqual(Array.from(r.subarray(2000, 2010)));
    expect(Array.from(roomImpulse(RATE)[0].subarray(5000, 5010))).toEqual(Array.from(l.subarray(5000, 5010)));
  });
});

describe("limiter curve", () => {
  it("is straight below the knee, never passes -1 dBFS, and is smooth and odd", () => {
    const c = limiterCurve(2001);
    const at = (x: number) => c[Math.round(((x + 1) / 2) * 2000)]!;
    expect(at(0.5)).toBeCloseTo(0.5, 3);
    expect(at(-0.5)).toBeCloseTo(-0.5, 3);
    expect(Math.max(...c)).toBeLessThan(LIMIT_CEILING);
    expect(Math.min(...c)).toBeGreaterThan(-LIMIT_CEILING);
    for (let i = 1; i < c.length; i++) expect(c[i]!).toBeGreaterThanOrEqual(c[i - 1]!);
  });
});
