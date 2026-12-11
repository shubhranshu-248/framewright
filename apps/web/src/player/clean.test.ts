import { describe, expect, it } from "vitest";
import { CLEAN, CleanGate } from "./clean";

const RATE = 8000;

/** Noise at `noise` level with a loud 440 Hz "word" from 3 s to 4 s. */
function run(noise: number): { between: number; word: number } {
  const g = new CleanGate(RATE, CLEAN.floorGain, CLEAN.over, CLEAN.maxNoise);
  let seed = 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  let between = 0;
  let word = 0;
  for (let i = 0; i < RATE * 5; i++) {
    const t = i / RATE;
    const speech = t >= 3 && t < 4 ? 0.5 * Math.sin(2 * Math.PI * 440 * t) : 0;
    const gain = g.step(Math.abs(speech + noise * rnd()));
    if (t > 2.5 && t < 2.9) between = Math.max(between, gain);
    if (t > 3.1 && t < 3.9) word = Math.min(word || 1, gain);
  }
  return { between, word };
}

describe("CleanGate", () => {
  it("turns noise down between words and leaves words alone", () => {
    const { between, word } = run(0.01);
    expect(between).toBeLessThan(0.2);
    expect(word).toBeGreaterThan(0.99);
  });

  it("never gates sound louder than -30 dBFS as if it were noise", () => {
    // Steady loud sound with no quiet gaps stays at full level.
    const g = new CleanGate(RATE, CLEAN.floorGain, CLEAN.over, CLEAN.maxNoise);
    let last = 0;
    for (let i = 0; i < RATE * 4; i++) last = g.step(0.3 * Math.abs(Math.sin((2 * Math.PI * 220 * i) / RATE)));
    expect(last).toBeGreaterThan(0.99);
  });

  it("can be rebuilt from its source text, as the worklet does", () => {
    const Rebuilt = new Function(`return (${CleanGate.toString()});`)() as typeof CleanGate;
    const a = new Rebuilt(RATE, CLEAN.floorGain, CLEAN.over, CLEAN.maxNoise);
    const b = new CleanGate(RATE, CLEAN.floorGain, CLEAN.over, CLEAN.maxNoise);
    for (let i = 0; i < 1000; i++) expect(a.step(i % 7 === 0 ? 0.4 : 0.001)).toBe(b.step(i % 7 === 0 ? 0.4 : 0.001));
  });
});
