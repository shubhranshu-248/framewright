import { describe, expect, it } from "vitest";
import { WebpAnimWriter, frameImage, webpChunks, webpPlan } from "./webp";

function riff(chunks: [string, number[]][]): Uint8Array {
  const parts: number[] = [..."WEBP"].map((c) => c.charCodeAt(0));
  for (const [id, data] of chunks) {
    parts.push(...[...id].map((c) => c.charCodeAt(0)), data.length & 255, (data.length >> 8) & 255, 0, 0, ...data);
    if (data.length & 1) parts.push(0);
  }
  const n = parts.length;
  return new Uint8Array([..."RIFF"].map((c) => c.charCodeAt(0)).concat([n & 255, (n >> 8) & 255, 0, 0], parts));
}

describe("animated WebP", () => {
  it("reads the chunks of a still WebP", () => {
    const still = riff([["VP8 ", [1, 2, 3]]]);
    expect(webpChunks(still).map((c) => [c.id, Array.from(c.data)])).toEqual([["VP8 ", [1, 2, 3]]]);
    expect(() => webpChunks(new Uint8Array(20))).toThrow();
  });

  it("keeps only the picture chunks of a frame and spots alpha", () => {
    const lossy = riff([["VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], ["ALPH", [9]], ["VP8 ", [1, 2]]]);
    const f = frameImage(lossy);
    expect(f.chunks.map((c) => c.id)).toEqual(["ALPH", "VP8 "]);
    expect(f.alpha).toBe(true);
    expect(frameImage(riff([["VP8L", [0x2f, 0, 0, 0, 0]]])).alpha).toBe(false);
    expect(frameImage(riff([["VP8L", [0x2f, 0, 0, 0, 0x10]]])).alpha).toBe(true);
    expect(() => frameImage(riff([["EXIF", [1]]]))).toThrow();
  });

  it("wraps frames in VP8X, ANIM and ANMF chunks", async () => {
    const w = new WebpAnimWriter(320, 180);
    w.add(riff([["VP8 ", [1, 2, 3]]]), 42);
    w.add(riff([["VP8 ", [4, 5]]]), 41);
    const out = new Uint8Array(await w.finish().arrayBuffer());
    const chunks = webpChunks(out);
    expect(chunks.map((c) => c.id)).toEqual(["VP8X", "ANIM", "ANMF", "ANMF"]);
    const vp8x = chunks[0]!.data;
    expect(vp8x[0]).toBe(0b10);
    expect(vp8x[4]! | (vp8x[5]! << 8)).toBe(319);
    expect(vp8x[7]! | (vp8x[8]! << 8)).toBe(179);
    const frame = chunks[2]!.data;
    expect(frame[6]! | (frame[7]! << 8)).toBe(319);
    expect(frame[12]).toBe(42);
    expect(frame[15]).toBe(0b10);
    expect(String.fromCharCode(...frame.subarray(16, 20))).toBe("VP8 ");
    // RIFF size covers everything after the first 8 bytes.
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
  });

  it("plans size and rate", () => {
    expect(webpPlan(30, 1920, 1080)).toEqual({ fps: 24, width: 1280, height: 720 });
    expect(webpPlan(12, 640, 360)).toEqual({ fps: 12, width: 640, height: 360 });
  });
});
