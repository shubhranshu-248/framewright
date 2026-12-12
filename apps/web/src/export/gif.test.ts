import { describe, expect, it } from "vitest";
import { GifWriter, gifPlan, indexPixels, lzw, palette } from "./gif";

/** A plain GIF LZW decoder, to check the encoder against. */
function unlzw(data: Uint8Array, minCode: number, count: number): Uint8Array {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  let size = minCode + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => [i]);
    size = minCode + 1;
  };
  reset();
  const out: number[] = [];
  let pos = 0;
  const read = () => {
    let v = 0;
    for (let i = 0; i < size; i++, pos++) if (data[pos >> 3]! & (1 << (pos & 7))) v |= 1 << i;
    return v;
  };
  let prev: number[] | null = null;
  while (pos + size <= data.length * 8) {
    const code = read();
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code]!;
    else if (prev) entry = [...prev, prev[0]!];
    else throw new Error("bad code");
    out.push(...entry);
    if (prev && dict.length < 4096) dict.push([...prev, entry[0]!]);
    if (dict.length === 1 << size && size < 12) size++;
    prev = entry;
  }
  expect(out.length).toBe(count);
  return Uint8Array.from(out);
}

describe("GIF writer", () => {
  it("LZW round-trips short, repetitive and long noisy data", () => {
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) % 256;
    const cases = [new Uint8Array([7]), new Uint8Array(5000).fill(9), Uint8Array.from({ length: 200_000 }, rnd), Uint8Array.from({ length: 30_000 }, (_, i) => (i >> 4) % 13)];
    for (const c of cases) expect(unlzw(lzw(c, 8), 8, c.length)).toEqual(c);
  });

  it("median cut keeps distinct colours and maps pixels to them", () => {
    const px = new Uint8ClampedArray(4 * 300);
    const cols = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
    for (let i = 0; i < 300; i++) px.set([...cols[i % 3]!, 255], i * 4);
    const pal = palette(px, 256, 1);
    expect(new Set(pal)).toEqual(new Set([0xff0000, 0x00ff00, 0x0000ff]));
    const idx = indexPixels(px, pal);
    expect(pal[idx[0]!]).toBe(0xff0000);
    expect(pal[idx[1]!]).toBe(0x00ff00);
  });

  it("writes a looping GIF with a frame per add", async () => {
    const w = new GifWriter(4, 2);
    w.add(new Uint8ClampedArray(32).fill(200), 7);
    w.add(new Uint8ClampedArray(32).fill(20), 7);
    const bytes = new Uint8Array(await w.finish().arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe("GIF89a");
    expect(bytes[6]).toBe(4);
    expect(bytes[8]).toBe(2);
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(bytes.filter((b, i) => b === 0x21 && bytes[i + 1] === 0xf9).length).toBe(2);
  });

  it("plans at most 15 fps and 960 on the longer side", () => {
    expect(gifPlan(30, 1920, 1080)).toEqual({ fps: 15, width: 960, height: 540 });
    expect(gifPlan(12, 640, 360)).toEqual({ fps: 12, width: 640, height: 360 });
    expect(gifPlan(30, 1080, 1920)).toEqual({ fps: 15, width: 540, height: 960 });
  });
});
