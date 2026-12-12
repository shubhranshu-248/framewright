import { describe, expect, it } from "vitest";
import { BLOCK, crc16, crc8, encodeFlac, residuals } from "./flac";
import { FORMATS, formatInfo } from "./formats";

const ascii = (s: string) => new TextEncoder().encode(s);

describe("FLAC writer", () => {
  it("uses FLAC's check sums", () => {
    expect(crc8(ascii("123456789"))).toBe(0xf4);
    expect(crc16(ascii("123456789"))).toBe(0xfee8);
  });

  it("predicts a straight line exactly from order 2", () => {
    const s = Int32Array.from({ length: 10 }, (_, i) => 5 + 3 * i);
    expect([...residuals(s, 2)]).toEqual(new Array(8).fill(0));
    expect([...residuals(s, 1)]).toEqual(new Array(9).fill(3));
  });

  it("writes STREAMINFO and frames that start on sync codes", async () => {
    const n = BLOCK * 2 + 100;
    const l = Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin(i * 0.02));
    const r = new Float32Array(n);
    const bytes = new Uint8Array(await encodeFlac([l, r], 48000, 24).arrayBuffer());
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("fLaC");
    expect(bytes[4]).toBe(0x80); // last block, STREAMINFO
    const info = bytes.subarray(8, 42);
    expect((info[10]! << 12) | (info[11]! << 4) | (info[12]! >> 4)).toBe(48000);
    expect(((info[12]! >> 1) & 7) + 1).toBe(2);
    expect((((info[12]! & 1) << 4) | (info[13]! >> 4)) + 1).toBe(24);
    expect(((info[14]! << 24) | (info[15]! << 16) | (info[16]! << 8) | info[17]!) >>> 0).toBe(n);
    // First frame header right after: sync code, then block size code 12 (4096).
    expect(bytes[42]).toBe(0xff);
    expect(bytes[43]! & 0xfe).toBe(0xf8);
    expect(bytes[44]! >> 4).toBe(12);
    // A smooth tone and a silent channel pack far below 24-bit PCM.
    expect(bytes.length).toBeLessThan(n * 2 * 3 * 0.5);
  });

  it("is offered as a sound-only format", () => {
    expect(formatInfo("flac")).toMatchObject({ ext: "flac", video: null, container: "flac" });
    expect(formatInfo("m4a")).toMatchObject({ ext: "m4a", video: null, container: "mp4" });
    expect(FORMATS.filter((f) => f.video === null).map((f) => f.id)).toEqual(["wav", "flac", "m4a", "mp3"]);
  });
});
