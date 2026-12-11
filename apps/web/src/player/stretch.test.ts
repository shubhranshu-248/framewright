import { describe, expect, it } from "vitest";
import { Stretcher } from "./stretch";

const RATE = 48_000;

function tone(freq: number, secs: number): Float32Array {
  const out = new Float32Array(Math.round(secs * RATE));
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / RATE);
  return out;
}

function stretch(input: Float32Array, speed: number, chunk: number): Float32Array {
  const st = new Stretcher(1, RATE, speed);
  const parts: Float32Array[] = [];
  for (let i = 0; i < input.length; i += chunk) parts.push(st.push([input.subarray(i, i + chunk)])[0]!);
  parts.push(st.flush()[0]!);
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Frequency from upward zero crossings, away from the ends. */
function pitch(x: Float32Array): number {
  const a = Math.round(x.length * 0.1);
  const b = Math.round(x.length * 0.9);
  let ups = 0;
  for (let i = a + 1; i < b; i++) if (x[i - 1]! < 0 && x[i]! >= 0) ups++;
  return ups / ((b - a) / RATE);
}

function rms(x: Float32Array): number {
  const a = Math.round(x.length * 0.1);
  const b = Math.round(x.length * 0.9);
  let s = 0;
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / (b - a));
}

describe("pitch-keeping time-stretch", () => {
  it.each([2, 0.5, 1.5, 4, 0.25])("plays %sx in input / speed samples at the same pitch and level", (speed) => {
    const input = tone(440, 2);
    const out = stretch(input, speed, 1500);
    expect(out.length).toBe(Math.round(input.length / speed));
    expect(pitch(out)).toBeGreaterThan(430);
    expect(pitch(out)).toBeLessThan(450);
    expect(rms(out)).toBeGreaterThan(0.33);
    expect(rms(out)).toBeLessThan(0.38);
  });

  it("gives the same result however the input is split", () => {
    const input = tone(220, 1);
    const a = stretch(input, 1.7, 512);
    const b = stretch(input, 1.7, 7000);
    expect(a.length).toBe(b.length);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i]! - b[i]!));
    expect(diff).toBeLessThan(1e-5);
  });
});
