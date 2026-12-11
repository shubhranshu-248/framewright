/**
 * Video scopes for the Color page: luma waveform, RGB parade and
 * vectorscope. They read a small copy of the program frame (display-referred
 * 8-bit RGBA, as the viewer shows it) and count where its pixels fall, so
 * the numbers match what the person sees. Rec.709 weights throughout.
 */

export type ScopeKind = "waveform" | "parade" | "vectorscope";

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

export function computeScope(kind: ScopeKind, px: Uint8ClampedArray, w: number, h: number): Counts {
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

const TRACE: Record<ScopeKind, (col: number, cols: number) => [number, number, number]> = {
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
export function paintCounts(kind: ScopeKind, c: Counts): ImageData {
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
export function drawScope(ctx: CanvasRenderingContext2D, kind: ScopeKind, c: Counts): void {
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
