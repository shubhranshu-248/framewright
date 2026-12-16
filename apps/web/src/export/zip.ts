/**
 * A minimal ZIP writer (stored entries, no compression): enough for an
 * image sequence, whose PNG frames are compressed already. Entries are
 * kept as Blobs so a long sequence need not sit in one big buffer.
 */

let table: Uint32Array | null = null;

/** CRC-32 (IEEE), as ZIP and PNG use. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

interface Entry {
  name: Uint8Array<ArrayBuffer>;
  crc: number;
  size: number;
  offset: number;
}

/** DOS date and time for the entries: when the file is made. */
function dosTime(d: Date): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [time, date];
}

export class ZipWriter {
  private parts: BlobPart[] = [];
  private entries: Entry[] = [];
  private offset = 0;
  private readonly when: [number, number];

  constructor(now = new Date()) {
    this.when = dosTime(now);
  }

  get count(): number {
    return this.entries.length;
  }

  /** Add a file; ZIP32 limits (4 GB, 65535 files) apply. */
  add(name: string, data: Uint8Array<ArrayBuffer>): void {
    this.put(name, crc32(data), data.length, new Blob([data]));
  }

  /**
   * Add a file kept as a Blob (a video on disk): its CRC is worked out a
   * piece at a time, and the bytes are only read again when the ZIP is saved.
   */
  async addBlob(name: string, blob: Blob, chunk = 8 << 20): Promise<void> {
    this.check(blob.size);
    let crc = 0;
    for (let at = 0; at < blob.size; at += chunk) crc = crc32(new Uint8Array(await blob.slice(at, at + chunk).arrayBuffer()), crc);
    this.put(name, crc, blob.size, blob);
  }

  private check(size: number): void {
    if (this.entries.length >= 0xffff) throw new Error("too many files for a ZIP");
    if (this.offset + size > 0xfffffff0) throw new Error("the ZIP would be over 4 GB; export a shorter range");
  }

  private put(name: string, crc: number, size: number, data: Blob): void {
    this.check(size);
    const nameBytes = new TextEncoder().encode(name);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true); // version needed
    head.setUint16(6, 0x0800, true); // UTF-8 names
    head.setUint16(8, 0, true); // stored
    head.setUint16(10, this.when[0], true);
    head.setUint16(12, this.when[1], true);
    head.setUint32(14, crc, true);
    head.setUint32(18, size, true);
    head.setUint32(22, size, true);
    head.setUint16(26, nameBytes.length, true);
    this.parts.push(head.buffer, nameBytes, data);
    this.entries.push({ name: nameBytes, crc, size, offset: this.offset });
    this.offset += 30 + nameBytes.length + size;
  }

  finish(): Blob {
    const central: BlobPart[] = [];
    let size = 0;
    for (const e of this.entries) {
      const d = new DataView(new ArrayBuffer(46));
      d.setUint32(0, 0x02014b50, true);
      d.setUint16(4, 20, true); // made by
      d.setUint16(6, 20, true);
      d.setUint16(8, 0x0800, true);
      d.setUint16(10, 0, true);
      d.setUint16(12, this.when[0], true);
      d.setUint16(14, this.when[1], true);
      d.setUint32(16, e.crc, true);
      d.setUint32(20, e.size, true);
      d.setUint32(24, e.size, true);
      d.setUint16(28, e.name.length, true);
      d.setUint32(42, e.offset, true);
      central.push(d.buffer, e.name);
      size += 46 + e.name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.entries.length, true);
    end.setUint16(10, this.entries.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...central, end.buffer], { type: "application/zip" });
  }
}

/** "name_00001.png": frame numbers padded so the files sort in order. */
export function frameName(base: string, i: number, count: number): string {
  const safe = base.replace(/[\\/:*?"<>|]/g, "-").trim() || "frame";
  return `${safe}_${String(i + 1).padStart(Math.max(5, String(count).length), "0")}.png`;
}

export interface ZipEntry {
  name: string;
  /** The entry's bytes, a slice of the ZIP (nothing is copied). */
  blob: Blob;
}

/**
 * The entries of a ZIP whose files are stored, not compressed, as
 * `ZipWriter` makes them. Read from the central directory at the end.
 */
export async function readStoredZip(zip: Blob): Promise<ZipEntry[]> {
  const tailLen = Math.min(zip.size, 22 + 0xffff);
  const tail = new DataView(await zip.slice(zip.size - tailLen).arrayBuffer());
  let end = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("not a ZIP file");
  const count = tail.getUint16(end + 10, true);
  const dirSize = tail.getUint32(end + 12, true);
  const dirAt = tail.getUint32(end + 16, true);
  const dir = new DataView(await zip.slice(dirAt, dirAt + dirSize).arrayBuffer());
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let i = 0, p = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50) throw new Error("the ZIP's file list is damaged");
    const method = dir.getUint16(p + 10, true);
    const size = dir.getUint32(p + 24, true);
    const nameLen = dir.getUint16(p + 28, true);
    const extraLen = dir.getUint16(p + 30, true);
    const commentLen = dir.getUint16(p + 32, true);
    const local = dir.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (method !== 0) throw new Error(`${name} is compressed; only ZIPs saved by Framewright open here`);
    const head = new DataView(await zip.slice(local, local + 30).arrayBuffer());
    const data = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    out.push({ name, blob: zip.slice(data, data + size) });
  }
  return out;
}
