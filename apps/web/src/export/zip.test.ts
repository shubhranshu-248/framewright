import { describe, expect, it } from "vitest";
import { ZipWriter, crc32, frameName, readStoredZip } from "./zip";

describe("ZIP writer", () => {
  it("computes CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("names frames so they sort", () => {
    expect(frameName("My cut", 0, 300)).toBe("My cut_00001.png");
    expect(frameName("a/b:c", 41, 120000)).toBe("a-b-c_000042.png");
  });

  it("writes stored entries with a central directory", async () => {
    const z = new ZipWriter(new Date(2026, 11, 12, 8, 30, 0));
    z.add("a.txt", new TextEncoder().encode("hello"));
    z.add("b.txt", new TextEncoder().encode("world!"));
    const out = new Uint8Array(await z.finish().arrayBuffer());
    const v = new DataView(out.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(14, true)).toBe(crc32(new TextEncoder().encode("hello")));
    expect(new TextDecoder().decode(out.subarray(30, 35))).toBe("a.txt");
    expect(new TextDecoder().decode(out.subarray(35, 40))).toBe("hello");
    const end = out.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const cd = v.getUint32(end + 16, true);
    expect(v.getUint32(cd, true)).toBe(0x02014b50);
    expect(v.getUint32(cd + 42, true)).toBe(0);
    expect(cd + v.getUint32(end + 12, true)).toBe(end);
  });

  it("streams a blob in chunks and reads the entries back", async () => {
    const big = new Uint8Array(70_000).map((_, i) => (i * 31) & 255);
    const z = new ZipWriter();
    await z.addBlob("big.bin", new Blob([big]), 4096);
    z.add("small.txt", new TextEncoder().encode("hi"));
    const entries = await readStoredZip(z.finish());
    expect(entries.map((e) => e.name)).toEqual(["big.bin", "small.txt"]);
    expect(new Uint8Array(await entries[0]!.blob.arrayBuffer())).toEqual(big);
    expect(await entries[1]!.blob.text()).toBe("hi");
  });

  it("refuses a file that is not a ZIP", async () => {
    await expect(readStoredZip(new Blob([new Uint8Array(40)]))).rejects.toThrow();
  });
});
