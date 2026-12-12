import { describe, expect, it } from "vitest";
import { realSecs, reverseFrames, reverseSound, type TimedFrame, type TimedSound } from "./reverse";

/** A 2 s "file" of 10 fps frames whose canvas is its index. */
function frames(start: number, end: number): AsyncIterable<TimedFrame<number>> {
  return (async function* () {
    for (let i = 0; i < 20; i++) {
      const ts = i / 10;
      // Like a decoder: the frame showing at `start` comes first.
      if (ts + 0.1 > start + 1e-9 && ts < end) yield { timestamp: ts, duration: 0.1, canvas: i };
    }
  })();
}

async function all<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("reversed clips", () => {
  it("maps virtual time to the mirrored moment", () => {
    expect(realSecs(10, 0)).toBeCloseTo(10, 2);
    expect(realSecs(10, 4)).toBeCloseTo(6, 2);
    expect(realSecs(10, 12)).toBe(0);
  });

  it("hands frames on back to front, once each, in virtual time", async () => {
    const got = await all(reverseFrames(frames, 2, 0, 2, (c) => c, 0.35));
    expect(got.map((f) => f.canvas)).toEqual([19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(got[0]!.timestamp).toBeCloseTo(0, 6);
    expect(got[19]!.timestamp).toBeCloseTo(1.9, 6);
    for (let i = 1; i < got.length; i++) expect(got[i]!.timestamp).toBeGreaterThan(got[i - 1]!.timestamp);
  });

  it("starts part way in", async () => {
    // Virtual 0.5..1.0 s is real 1.0..1.5 s: frames 14 down to 10.
    const got = await all(reverseFrames(frames, 2, 0.5, 1, (c) => c, 0.3));
    expect(got.map((f) => f.canvas)).toEqual([14, 13, 12, 11, 10]);
  });

  it("plays sound backwards across window edges", async () => {
    const rate = 10;
    // 3 s of samples counting up, in 0.4 s blocks.
    const make = (c: number, l: number, r: number) => fakeBuffer(c, l, r);
    const blocks = (start: number, end: number): AsyncIterable<TimedSound> =>
      (async function* () {
        for (let b = 0; b * 0.4 < 3; b++) {
          const ts = b * 0.4;
          const len = Math.min(4, 30 - b * 4);
          if (ts + len / rate > start + 1e-9 && ts < end) {
            const buf = fakeBuffer(1, len, rate);
            buf.getChannelData(0).set(Array.from({ length: len }, (_, i) => b * 4 + i));
            yield { timestamp: ts, duration: len / rate, buffer: buf };
          }
        }
      })();
    const got = await all(reverseSound(blocks, 3, 0, 3, make, 1));
    const samples = got.flatMap((g) => Array.from(g.buffer.getChannelData(0)));
    expect(samples).toEqual(Array.from({ length: 30 }, (_, i) => 29 - i));
    expect(got[0]!.timestamp).toBeCloseTo(0, 6);
    for (let i = 1; i < got.length; i++) expect(got[i]!.timestamp).toBeCloseTo(got[i - 1]!.timestamp + got[i - 1]!.duration, 6);
  });
});

function fakeBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c]! } as unknown as AudioBuffer;
}
