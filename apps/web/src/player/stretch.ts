/**
 * Time-stretch that keeps pitch (WSOLA: waveform-similarity overlap-add).
 * Sound is cut into 40 ms frames that overlap by half; each new frame is
 * taken from near where the speed says it should come from, at the offset
 * whose waveform best continues the previous frame, so the joins line up
 * and no pitch shift or phasing is heard. Streaming: feed blocks as they
 * are decoded and play what comes out.
 */
export class Stretcher {
  readonly frame: number;
  readonly hs: number;
  readonly ha: number;
  readonly delta: number;
  private readonly win: Float32Array;
  private readonly firstWin: Float32Array;
  private input: Float32Array[];
  /** Absolute index of input[c][0]. */
  private base = 0;
  /** Samples pushed so far. */
  private pushed = 0;
  private acc: Float32Array[];
  private k = 0;
  private prev = 0;
  private emitted = 0;
  private done = false;

  constructor(
    readonly channels: number,
    readonly rate: number,
    readonly speed: number,
  ) {
    this.frame = Math.max(64, 2 * Math.round((0.04 * rate) / 2));
    this.hs = this.frame / 2;
    this.ha = this.hs * speed;
    this.delta = Math.round(0.012 * rate);
    this.win = new Float32Array(this.frame);
    for (let n = 0; n < this.frame; n++) this.win[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / this.frame);
    // The first frame has nothing before it to overlap, so it starts at full level.
    this.firstWin = this.win.map((w, n) => (n < this.hs ? 1 : w));
    this.input = Array.from({ length: channels }, () => new Float32Array(0));
    this.acc = Array.from({ length: channels }, () => new Float32Array(this.frame));
  }

  /** Output length for `inputSamples` of input: input / speed. */
  outputLength(inputSamples: number): number {
    return Math.round(inputSamples / this.speed);
  }

  /** Feed the next samples (one array per channel); returns what is ready to play. */
  push(block: readonly Float32Array[]): Float32Array[] {
    const n = block[0]?.length ?? 0;
    if (n === 0 || this.done) return this.input.map(() => new Float32Array(0));
    this.input = this.input.map((buf, c) => {
      const next = new Float32Array(buf.length + n);
      next.set(buf);
      next.set(block[Math.min(c, block.length - 1)]!, buf.length);
      return next;
    });
    this.pushed += n;
    return this.run(this.pushed);
  }

  /** The rest, once the input has ended; output totals input / speed samples. */
  flush(): Float32Array[] {
    if (this.done) return this.input.map(() => new Float32Array(0));
    const total = this.outputLength(this.pushed);
    // Pad with silence so the last frames can be placed.
    const pad = this.frame + 2 * this.delta + Math.ceil(this.ha) + this.hs;
    this.input = this.input.map((buf) => {
      const next = new Float32Array(buf.length + pad);
      next.set(buf);
      return next;
    });
    const out = this.run(this.pushed + pad, total);
    // Then the overlap still waiting in the accumulator.
    const want = Math.max(0, total - this.emitted);
    const tail = this.acc.map((a) => a.slice(0, Math.min(want, a.length)));
    this.emitted += tail[0]!.length;
    this.done = true;
    return out.map((o, c) => {
      const both = new Float32Array(o.length + tail[c]!.length);
      both.set(o);
      both.set(tail[c]!, o.length);
      return both;
    });
  }

  /** Place every frame whose input is available (up to absolute sample `avail`), stopping at `limit` output samples. */
  private run(avail: number, limit = Number.POSITIVE_INFINITY): Float32Array[] {
    const chunks: Float32Array[][] = this.input.map(() => []);
    for (;;) {
      if (this.emitted >= limit) break;
      const ideal = Math.round(this.k * this.ha);
      const need = this.k === 0 ? this.frame : Math.max(ideal + this.delta + this.frame, this.prev + this.hs + this.frame);
      if (need > avail) break;
      const chosen = this.k === 0 ? 0 : this.best(ideal);
      const w = this.k === 0 ? this.firstWin : this.win;
      const off = chosen - this.base;
      for (let c = 0; c < this.channels; c++) {
        const src = this.input[c]!;
        const acc = this.acc[c]!;
        for (let n = 0; n < this.frame; n++) acc[n]! += src[off + n]! * w[n]!;
        const take = Math.min(this.hs, limit - this.emitted);
        chunks[c]!.push(acc.slice(0, take));
        acc.copyWithin(0, this.hs);
        acc.fill(0, this.frame - this.hs);
      }
      this.emitted += Math.min(this.hs, limit - this.emitted);
      this.prev = chosen;
      this.k++;
      this.trim();
    }
    return chunks.map((list) => {
      const len = list.reduce((s, a) => s + a.length, 0);
      const out = new Float32Array(len);
      let at = 0;
      for (const a of list) {
        out.set(a, at);
        at += a.length;
      }
      return out;
    });
  }

  /** The start near `ideal` whose first half best continues the previous frame (normalised cross-correlation, every 4th sample). */
  private best(ideal: number): number {
    const natural = this.prev + this.hs - this.base;
    const lo = Math.max(this.base, ideal - this.delta);
    const hi = ideal + this.delta;
    const step = 4;
    let bestAt = Math.max(lo, Math.min(hi, ideal));
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let cand = lo; cand <= hi; cand++) {
      const o = cand - this.base;
      let dot = 0;
      let energy = 1e-9;
      for (let n = 0; n < this.hs; n += step) {
        let a = 0;
        let b = 0;
        for (let c = 0; c < this.channels; c++) {
          a += this.input[c]![o + n]!;
          b += this.input[c]![natural + n]!;
        }
        dot += a * b;
        energy += a * a;
      }
      const score = dot / Math.sqrt(energy);
      if (score > bestScore) {
        bestScore = score;
        bestAt = cand;
      }
    }
    return bestAt;
  }

  /** Drop input no future frame can reach. */
  private trim(): void {
    const keep = Math.min(this.prev + this.hs, Math.round(this.k * this.ha) - this.delta);
    const drop = keep - this.base;
    if (drop < 8192) return;
    this.input = this.input.map((buf) => buf.slice(drop));
    this.base += drop;
  }
}

/** A decoded block, as mediabunny's AudioBufferSink yields them. */
export interface Block {
  buffer: AudioBuffer;
  timestamp: number;
  duration: number;
}

/**
 * Pitch-kept sound for the media from `fromSrc` to `toSrc` (source seconds)
 * played at `speed`. Yields buffers at `at` seconds after the start of the
 * stretched sound, i.e. timeline seconds after the clip time of `fromSrc`.
 */
export async function* keepPitch(blocks: AsyncIterable<Block>, fromSrc: number, toSrc: number, speed: number): AsyncGenerator<{ buffer: AudioBuffer; at: number }> {
  let st: Stretcher | null = null;
  let out = 0;
  const wrap = (chans: Float32Array[], rate: number) => {
    const len = chans[0]?.length ?? 0;
    if (len === 0) return null;
    const buffer = new AudioBuffer({ numberOfChannels: chans.length, length: len, sampleRate: rate });
    chans.forEach((d, c) => buffer.copyToChannel(d as Float32Array<ArrayBuffer>, c));
    const item = { buffer, at: out / rate };
    out += len;
    return item;
  };
  for await (const block of blocks) {
    const buf = block.buffer;
    const rate = buf.sampleRate;
    const a = Math.max(0, Math.round((fromSrc - block.timestamp) * rate));
    const b = Math.min(buf.length, Math.round((toSrc - block.timestamp) * rate));
    if (b <= a) continue;
    st ??= new Stretcher(buf.numberOfChannels, rate, speed);
    const chans = Array.from({ length: st.channels }, (_, c) => buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)).subarray(a, b));
    const item = wrap(st.push(chans), rate);
    if (item) yield item;
  }
  if (st) {
    const item = wrap(st.flush(), st.rate);
    if (item) yield item;
  }
}
