/**
 * A small lossless FLAC encoder for sound-only exports (8.11). Browsers do
 * not encode FLAC, so the app writes it: fixed blocks of 4096 samples,
 * each channel as a constant, verbatim, or fixed-predictor subframe
 * (orders 0 to 4) with partitioned Rice-coded residuals. Every decoder
 * reads this subset; the file opens anywhere FLAC does.
 */

export const BLOCK = 4096;

class Bits {
  private buf = new Uint8Array(1 << 16);
  private len = 0;
  private acc = 0;
  private n = 0;

  private push(byte: number): void {
    if (this.len === this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.len++] = byte;
  }

  /** Write the low `bits` (0..32) of `value`, most significant first. */
  write(value: number, bits: number): void {
    while (bits > 0) {
      const take = Math.min(bits, 8 - this.n);
      const shift = bits - take;
      const part = Math.floor(value / 2 ** shift) & ((1 << take) - 1);
      this.acc = (this.acc << take) | part;
      this.n += take;
      bits -= take;
      if (this.n === 8) {
        this.push(this.acc);
        this.acc = 0;
        this.n = 0;
      }
    }
  }

  /** `count` zero bits then a one. */
  unary(count: number): void {
    while (count >= 24) {
      this.write(0, 24);
      count -= 24;
    }
    this.write(1, count + 1);
  }

  /** Pad with zeros to a byte boundary. */
  align(): void {
    if (this.n) this.write(0, 8 - this.n);
  }

  get bytes(): Uint8Array {
    return this.buf.subarray(0, this.len);
  }

  get length(): number {
    return this.len;
  }
}

const CRC8 = new Uint8Array(256);
const CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  CRC8[i] = c;
  let d = i << 8;
  for (let k = 0; k < 8; k++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
  CRC16[i] = d;
}

export function crc8(b: Uint8Array): number {
  let c = 0;
  for (const x of b) c = CRC8[c ^ x]!;
  return c;
}

export function crc16(b: Uint8Array): number {
  let c = 0;
  for (const x of b) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ x]!;
  return c;
}

/** Fixed-predictor residuals of order 0..4 (for samples from `order` on). */
export function residuals(s: Int32Array, order: number): Int32Array {
  const out = new Int32Array(s.length - order);
  for (let i = order; i < s.length; i++) {
    let p = 0;
    if (order === 1) p = s[i - 1]!;
    else if (order === 2) p = 2 * s[i - 1]! - s[i - 2]!;
    else if (order === 3) p = 3 * s[i - 1]! - 3 * s[i - 2]! + s[i - 3]!;
    else if (order === 4) p = 4 * s[i - 1]! - 6 * s[i - 2]! + 4 * s[i - 3]! - s[i - 4]!;
    out[i - order] = s[i]! - p;
  }
  return out;
}

const zig = (r: number) => (r >= 0 ? 2 * r : -2 * r - 1);

/** Best Rice parameter (RICE2: 0..30) for a run of residuals, and its cost in bits. */
function rice(res: Int32Array, from: number, to: number): { k: number; bits: number } {
  let sum = 0;
  for (let i = from; i < to; i++) sum += zig(res[i]!);
  const n = to - from;
  const guess = n > 0 && sum > n ? Math.floor(Math.log2(sum / n)) : 0;
  let best = { k: 0, bits: Infinity };
  for (let k = Math.max(0, guess - 1); k <= Math.min(30, guess + 1); k++) {
    let bits = n * (k + 1);
    for (let i = from; i < to; i++) bits += Math.floor(zig(res[i]!) / 2 ** k);
    if (bits < best.bits) best = { k, bits };
  }
  return best;
}

/** The cheapest partitioning (order 0..6) of a block's residuals. */
function plan(res: Int32Array, blockSize: number, order: number): { p: number; ks: number[]; bits: number } {
  let best = { p: 0, ks: [0], bits: Infinity };
  for (let p = 0; p <= 6; p++) {
    const parts = 1 << p;
    if (blockSize % parts || blockSize / parts <= order) break;
    const size = blockSize / parts;
    const ks: number[] = [];
    let bits = 0;
    for (let j = 0; j < parts; j++) {
      const from = j === 0 ? 0 : j * size - order;
      const to = (j + 1) * size - order;
      const r = rice(res, from, to);
      ks.push(r.k);
      bits += 5 + r.bits;
    }
    if (bits < best.bits) best = { p, ks, bits };
  }
  return best;
}

function subframe(w: Bits, s: Int32Array, bps: number): void {
  if (s.every((v) => v === s[0])) {
    w.write(0, 8); // zero bit, CONSTANT, no wasted bits
    w.write(s[0]! >>> 0, bps);
    return;
  }
  let best: { order: number; res: Int32Array; plan: ReturnType<typeof plan> } | null = null;
  let bestBits = s.length * bps;
  for (let order = 0; order <= 4 && order < s.length; order++) {
    const res = residuals(s, order);
    const pl = plan(res, s.length, order);
    const bits = order * bps + 6 + pl.bits;
    if (bits < bestBits) {
      bestBits = bits;
      best = { order, res, plan: pl };
    }
  }
  if (!best) {
    w.write(0b00000010, 8); // VERBATIM
    for (const v of s) w.write(v >>> 0, bps);
    return;
  }
  w.write(0, 1);
  w.write(0b001000 | best.order, 6);
  w.write(0, 1);
  for (let i = 0; i < best.order; i++) w.write(s[i]! >>> 0, bps);
  const { p, ks } = best.plan;
  w.write(0b01, 2); // RICE2: 5-bit parameters
  w.write(p, 4);
  const size = s.length >> p;
  for (let j = 0; j < ks.length; j++) {
    const k = ks[j]!;
    w.write(k, 5);
    const from = j === 0 ? 0 : j * size - best.order;
    const to = (j + 1) * size - best.order;
    for (let i = from; i < to; i++) {
      const u = zig(best.res[i]!);
      const q = Math.floor(u / 2 ** k);
      w.unary(q);
      if (k) w.write(u % 2 ** k, k);
    }
  }
}

/** Frame number as FLAC's UTF-8-like code. */
function utf8(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  let bytes = 2;
  while (n >= 2 ** (5 * bytes + 1)) bytes++;
  for (let i = bytes - 1; i > 0; i--) {
    out.unshift(0x80 | (n & 0x3f));
    n = Math.floor(n / 64);
  }
  out.unshift(((0xff00 >> bytes) & 0xff) | n);
  return out;
}

/**
 * Encode planar float channels (-1..1) as a FLAC file of `bits` (16 or 24)
 * per sample.
 */
export function encodeFlac(channels: readonly Float32Array[], sampleRate: number, bits: 16 | 24 = 24): Blob {
  const nch = channels.length;
  const total = channels[0]?.length ?? 0;
  const scale = 2 ** (bits - 1);
  const parts: Uint8Array[] = [];
  const head = new Bits();
  head.write(0x664c6143, 32); // "fLaC"
  head.write(0x80, 8); // last metadata block, STREAMINFO
  head.write(34, 24);
  head.write(Math.min(BLOCK, Math.max(16, total)), 16);
  head.write(BLOCK, 16);
  head.write(0, 24);
  head.write(0, 24);
  head.write(sampleRate, 20);
  head.write(nch - 1, 3);
  head.write(bits - 1, 5);
  head.write(Math.floor(total / 2 ** 32), 4);
  head.write(total >>> 0, 32);
  for (let i = 0; i < 4; i++) head.write(0, 32); // no MD5
  parts.push(head.bytes.slice());
  const ints = channels.map(() => new Int32Array(BLOCK));
  for (let start = 0, frame = 0; start < total; start += BLOCK, frame++) {
    const n = Math.min(BLOCK, total - start);
    for (let c = 0; c < nch; c++) {
      const src = channels[c]!;
      const dst = ints[c]!;
      for (let i = 0; i < n; i++) dst[i] = Math.max(-scale, Math.min(scale - 1, Math.round(src[start + i]! * scale)));
    }
    const w = new Bits();
    w.write(0b11111111111110, 14);
    w.write(0, 2); // reserved, fixed block size
    w.write(n === BLOCK ? 12 : 7, 4); // 4096, or an explicit 16-bit size
    w.write(0, 4); // sample rate from STREAMINFO
    w.write(nch - 1, 4); // independent channels
    w.write(bits === 24 ? 0b110 : 0b100, 3);
    w.write(0, 1);
    for (const b of utf8(frame)) w.write(b, 8);
    if (n !== BLOCK) w.write(n - 1, 16);
    w.write(crc8(w.bytes), 8);
    for (let c = 0; c < nch; c++) subframe(w, ints[c]!.subarray(0, n), bits);
    w.align();
    w.write(crc16(w.bytes), 16);
    parts.push(w.bytes.slice());
  }
  return new Blob(parts as BlobPart[], { type: "audio/flac" });
}
