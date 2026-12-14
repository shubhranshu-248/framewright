import { describe, expect, it } from "vitest";
import { bestLag, blend } from "./enhance-speech";

describe("enhance speech", () => {
  it("lines the model's output up with the input and blends", () => {
    const dry = Float32Array.from([1, 2, 3, 4]);
    const wet = Float32Array.from([0, 0, 10, 20, 30, 40]);
    expect([...blend(dry, wet, 2, 1, 4)]).toEqual([10, 20, 30, 40]);
    expect([...blend(dry, wet, 2, 0, 4)]).toEqual([1, 2, 3, 4]);
    expect([...blend(dry, wet, 2, 0.5, 5)]).toEqual([5.5, 11, 16.5, 22, 0]);
  });

  it("finds the lag between two signals", () => {
    const dry = new Float32Array(4000);
    for (let i = 0; i < dry.length; i++) dry[i] = Math.sin(i * 0.37) * Math.sin(i * 0.011) + (i % 97 === 0 ? 1 : 0);
    const wet = new Float32Array(dry.length + 1000);
    wet.set(dry, 640);
    expect(bestLag(dry, wet, 1000)).toBe(640);
  });
});

describe("chunksOf", () => {
  it("covers the file once, each piece with a lead-in", async () => {
    const { chunksOf } = await import("./enhance-speech");
    expect(chunksOf(150, 60, 1)).toEqual([
      { from: 0, keep: 0, to: 60 },
      { from: 59, keep: 60, to: 120 },
      { from: 119, keep: 120, to: 150 },
    ]);
    expect(chunksOf(30, 60, 1)).toEqual([{ from: 0, keep: 0, to: 30 }]);
    expect(chunksOf(0)).toEqual([]);
  });
});
