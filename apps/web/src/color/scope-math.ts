/**
 * Video scopes for the Color page: luma waveform, RGB parade,
 * vectorscope and histogram. They read a small copy of the program frame (display-referred
 * 8-bit RGBA, as the viewer shows it) and count where its pixels fall, so
 * the numbers match what the person sees. Rec.709 weights throughout.
 */

export type ScopeKind = "waveform" | "parade" | "vectorscope" | "histogram";
/** The scopes drawn from counts on a grid (the histogram has its own). */
export type GridScope = Exclude<ScopeKind, "histogram">;

/** Rows in a waveform (each row is two 8-bit code values). */
export const WAVE_ROWS = 128;
/** Width and height of the vectorscope grid. */
export const VECTOR_SIZE = 128;

export interface Counts {
  cols: number;
  rows: number;
  /** counts[row * cols + col]; row 0 is the top (100%). */
  counts: Uint32Array;
  /** Samples counted, to scale brightness. */
  samples: number;
}

export function luma709(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function row(v: number): number {
  return WAVE_ROWS - 1 - Math.min(WAVE_ROWS - 1, Math.max(0, Math.floor(v / 2)));
}

/** Luma waveform: one column per image column. */
export function waveform(px: Uint8ClampedArray, w: number, h: number): Counts {
  const counts = new Uint32Array(w * WAVE_ROWS);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      counts[row(luma709(px[i]!, px[i + 1]!, px[i + 2]!)) * w + x]!++;
    }
  }
  return { cols: w, rows: WAVE_ROWS, counts, samples: w * h };
}

/** RGB parade: red, green and blue waveforms side by side (3 × w columns). */
export function parade(px: Uint8ClampedArray, w: number, h: number): Counts {
  const cols = w * 3;
  const counts = new Uint32Array(cols * WAVE_ROWS);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) counts[row(px[i + c]!) * cols + c * w + x]!++;
    }
  }
  return { cols, rows: WAVE_ROWS, counts, samples: w * h * 3 };
}

/** Where a colour lands on the vectorscope grid (Cb right, Cr up). */
export function vectorPoint(r: number, g: number, b: number): [number, number] {
  const y = luma709(r, g, b);
  const cb = (b - y) / 1.8556 / 255; // -0.5 .. 0.5
  const cr = (r - y) / 1.5748 / 255;
  const n = VECTOR_SIZE;
  const x = Math.min(n - 1, Math.max(0, Math.floor((cb + 0.5) * n)));
  const yy = Math.min(n - 1, Math.max(0, Math.floor((0.5 - cr) * n)));
  return [x, yy];
}

export function vectorscope(px: Uint8ClampedArray, w: number, h: number): Counts {
  const n = VECTOR_SIZE;
  const counts = new Uint32Array(n * n);
  for (let i = 0; i < w * h * 4; i += 4) {
    const [x, y] = vectorPoint(px[i]!, px[i + 1]!, px[i + 2]!);
    counts[y * n + x]!++;
  }
  return { cols: n, rows: n, counts, samples: w * h };
}

export function computeScope(kind: GridScope, px: Uint8ClampedArray, w: number, h: number): Counts {
  return kind === "waveform" ? waveform(px, w, h) : kind === "parade" ? parade(px, w, h) : vectorscope(px, w, h);
}

/**
 * Brightness of a cell, 0..1. A square-root curve keeps sparse traces
 * visible without letting flat areas burn out.
 */
export function cellLevel(count: number, c: Counts): number {
  if (count === 0) return 0;
  const expected = c.samples / (c.cols * c.rows);
  return Math.min(1, Math.sqrt(count / (expected * 6)) + 0.12);
}

const TRACE: Record<GridScope, (col: number, cols: number) => [number, number, number]> = {
  // Brand amber for luma.
  waveform: () => [240, 166, 58],
  parade: (col, cols) => {
    const third = Math.floor((col * 3) / cols);
    return third === 0 ? [235, 80, 70] : third === 1 ? [90, 210, 110] : [95, 140, 240];
  },
  // Brand signal blue for the vectorscope.
  vectorscope: () => [95, 180, 214],
};

/** Paint counts into RGBA pixels (cols × rows), on a transparent ground. */
export function paintCounts(kind: GridScope, c: Counts): ImageData {
  const img = new ImageData(c.cols, c.rows);
  const d = img.data;
  for (let r = 0; r < c.rows; r++) {
    for (let col = 0; col < c.cols; col++) {
      const k = r * c.cols + col;
      const v = cellLevel(c.counts[k]!, c);
      if (v === 0) continue;
      const [cr, cg, cb] = TRACE[kind](col, c.cols);
      d[k * 4] = cr;
      d[k * 4 + 1] = cg;
      d[k * 4 + 2] = cb;
      d[k * 4 + 3] = Math.round(v * 255);
    }
  }
  return img;
}

/** Draw the scope and its graticule onto `ctx` (its canvas's full size). */
export function drawScope(ctx: CanvasRenderingContext2D, kind: GridScope, c: Counts): void {
  const { width: W, height: H } = ctx.canvas;
  ctx.clearRect(0, 0, W, H);
  const src = new OffscreenCanvas(c.cols, c.rows);
  src.getContext("2d")!.putImageData(paintCounts(kind, c), 0, 0);
  ctx.save();
  ctx.strokeStyle = "rgba(230,232,235,0.16)";
  ctx.fillStyle = "rgba(230,232,235,0.45)";
  ctx.font = "10px 'JetBrains Mono', monospace";
  ctx.lineWidth = 1;
  if (kind === "vectorscope") {
    const s = Math.min(W, H);
    const ox = (W - s) / 2;
    const oy = (H - s) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, ox, oy, s, s);
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, s / 2 - 1, 0, Math.PI * 2);
    ctx.moveTo(ox, H / 2);
    ctx.lineTo(ox + s, H / 2);
    ctx.moveTo(W / 2, oy);
    ctx.lineTo(W / 2, oy + s);
    ctx.stroke();
    // Skin tone line: the hue of typical skin, about 123° from +Cb.
    ctx.strokeStyle = "rgba(240,166,58,0.45)";
    ctx.beginPath();
    ctx.moveTo(W / 2, H / 2);
    const a = (123 * Math.PI) / 180;
    ctx.lineTo(W / 2 + Math.cos(a) * (s / 2), H / 2 - Math.sin(a) * (s / 2));
    ctx.stroke();
    // Primary and secondary targets at 75%.
    const targets: [string, number, number, number][] = [
      ["R", 191, 0, 0], ["Y", 191, 191, 0], ["G", 0, 191, 0], ["C", 0, 191, 191], ["B", 0, 0, 191], ["M", 191, 0, 191],
    ];
    for (const [label, r, g, b] of targets) {
      const [gx, gy] = vectorPoint(r, g, b);
      ctx.fillText(label, ox + (gx / c.cols) * s - 3, oy + (gy / c.rows) * s + 3);
    }
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, 0, 0, W, H);
    ctx.beginPath();
    for (const pct of [0, 25, 50, 75, 100]) {
      const y = Math.round((1 - pct / 100) * (H - 1)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.fillText(String(pct), 3, Math.min(H - 3, Math.max(10, y - 2)));
    }
    if (kind === "parade") {
      for (const f of [1 / 3, 2 / 3]) {
        const x = Math.round(W * f) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export interface Histogram {
  /** 256 bins each, by 8-bit code value. */
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  samples: number;
}

/** How many pixels sit at each level, per channel and for Rec.709 luma. */
export function histogram(px: Uint8ClampedArray, w: number, h: number): Histogram {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const R = px[i * 4]!;
    const G = px[i * 4 + 1]!;
    const B = px[i * 4 + 2]!;
    r[R]!++;
    g[G]!++;
    b[B]!++;
    luma[Math.min(255, Math.round(luma709(R, G, B)))]!++;
  }
  return { r, g, b, luma, samples: n };
}

/**
 * The tallest bar to scale to. Pure black or white (a letterbox, a white
 * card) would flatten everything else, so the two end bins are left out
 * unless nothing else is there; they then run off the top.
 */
export function histogramPeak(h: Histogram): number {
  let peak = 0;
  for (const ch of [h.r, h.g, h.b, h.luma]) for (let i = 1; i < 255; i++) peak = Math.max(peak, ch[i]!);
  if (peak > 0) return peak;
  for (const ch of [h.r, h.g, h.b, h.luma]) peak = Math.max(peak, ch[0]!, ch[255]!);
  return Math.max(1, peak);
}

/** Draw red, green and blue as overlapping areas (white where all three agree), luma as a line. */
export function drawHistogram(ctx: CanvasRenderingContext2D, h: Histogram): void {
  const { width: W, height: H } = ctx.canvas;
  ctx.clearRect(0, 0, W, H);
  const peak = histogramPeak(h);
  const yOf = (v: number) => H - Math.min(1, v / peak) * (H - 4);
  const xOf = (i: number) => (i / 255) * (W - 1);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const fills: [Uint32Array, string][] = [
    [h.r, "rgba(235,80,70,0.55)"],
    [h.g, "rgba(90,210,110,0.55)"],
    [h.b, "rgba(95,140,240,0.55)"],
  ];
  for (const [ch, colour] of fills) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < 256; i++) ctx.lineTo(xOf(i), yOf(ch[i]!));
    ctx.lineTo(W - 1, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.strokeStyle = "rgba(240,166,58,0.9)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 256; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, xOf(i), yOf(h.luma[i]!));
  ctx.stroke();
  ctx.strokeStyle = "rgba(230,232,235,0.16)";
  ctx.fillStyle = "rgba(230,232,235,0.45)";
  ctx.font = "10px 'JetBrains Mono', monospace";
  ctx.beginPath();
  for (const pct of [0, 25, 50, 75, 100]) {
    const x = Math.round((pct / 100) * (W - 1)) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.fillText(String(pct), Math.min(W - 20, Math.max(2, x + 3)), 11);
  }
  ctx.stroke();
  ctx.restore();
}
