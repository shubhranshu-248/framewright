import type { TitleStyle, TitleVisual } from "@framewright/engine-wasm";
import { shapeBox } from "./shapes";

export const VISUAL_NAMES: Record<Exclude<TitleVisual, "none">, string> = {
  bars: "Bars",
  mirror: "Mirrored bars",
  wave: "Wave",
  ring: "Ring",
};

export const hasVisual = (style: TitleStyle) => !!style.visual && style.visual !== "none";

/** How many bars to draw from the bands: fewer, wider bars in a narrow box. */
export function barCount(width: number, bands: number): number {
  return Math.max(8, Math.min(bands, Math.floor(width / 14)));
}

/** `levels` resampled to `n` values (averaging neighbours). */
export function resample(levels: readonly number[], n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * levels.length) / n;
    const b = ((i + 1) * levels.length) / n;
    let s = 0;
    let w = 0;
    for (let k = Math.floor(a); k < Math.ceil(b); k++) {
      const part = Math.min(b, k + 1) - Math.max(a, k);
      s += (levels[k] ?? 0) * part;
      w += part;
    }
    out.push(w ? s / w : 0);
  }
  return out;
}

/** Draw the title's visualiser in its shape box from the spectrum it carries. */
export function drawVisual(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  if (!hasVisual(style)) return;
  const box = shapeBox(style, width, height);
  const levels = style.spectrum ?? [];
  const color = style.visualColor || style.color;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  const n = barCount(box.w, Math.max(1, levels.length));
  const v = resample(levels.length ? levels : [0], n);
  // A floor so silent bars still show where the visualiser is.
  const minH = Math.max(2, box.h * 0.02);
  switch (style.visual) {
    case "bars":
    case "mirror": {
      const slot = box.w / n;
      const bw = Math.max(1, slot * 0.68);
      for (let i = 0; i < n; i++) {
        const h = Math.max(minH, v[i]! * box.h);
        const x = box.left + i * slot + (slot - bw) / 2;
        const y = style.visual === "bars" ? box.top + box.h - h : box.top + (box.h - h) / 2;
        roundRect(ctx, x, y, bw, h, Math.min(bw / 2, 6));
      }
      break;
    }
    case "wave": {
      const mid = box.top + box.h / 2;
      const pts = v.map((x, i) => [box.left + (i / Math.max(1, n - 1)) * box.w, Math.max(minH / 2, (x * box.h) / 2)] as const);
      ctx.beginPath();
      ctx.moveTo(box.left, mid);
      for (let i = 0; i < pts.length; i++) {
        const [x, a] = pts[i]!;
        const [px, pa] = pts[i - 1] ?? [box.left, 0];
        ctx.bezierCurveTo((px + x) / 2, mid - pa, (px + x) / 2, mid - a, x, mid - a);
      }
      for (let i = pts.length - 1; i >= 0; i--) {
        const [x, a] = pts[i]!;
        const [nx, na] = pts[i + 1] ?? [box.left + box.w, 0];
        ctx.bezierCurveTo((nx + x) / 2, mid + na, (nx + x) / 2, mid + a, x, mid + a);
      }
      ctx.closePath();
      ctx.globalAlpha = 0.9;
      ctx.fill();
      break;
    }
    case "ring": {
      const cx = box.left + box.w / 2;
      const cy = box.top + box.h / 2;
      const r = Math.min(box.w, box.h) * 0.3;
      const len = Math.min(box.w, box.h) * 0.2;
      // The bands go round once, mirrored, so the ring is symmetric.
      const all = [...v, ...[...v].reverse()];
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2, ((2 * Math.PI * r) / all.length) * 0.55);
      for (let i = 0; i < all.length; i++) {
        const a = (i / all.length) * 2 * Math.PI - Math.PI / 2;
        const l = Math.max(minH, all[i]! * len);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(a) * (r + l), cy + Math.sin(a) * (r + l));
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/** A visualiser title: a wide strip near the bottom (bars) or a ring in the middle. */
export function visualPreset(kind: Exclude<TitleVisual, "none">, aspect: number): TitleStyle {
  const base: TitleStyle = { text: "", size: 56, color: "#ffffff", x: 500, y: 500, backdrop: false, shadow: 0, visual: kind, visualColor: "#f0a63a" };
  switch (kind) {
    case "bars":
      return { ...base, y: 820, shapeW: 800, shapeH: 220 };
    case "mirror":
      return { ...base, y: 500, shapeW: 800, shapeH: 300 };
    case "wave":
      return { ...base, y: 760, shapeW: 900, shapeH: 260 };
    case "ring":
      return { ...base, shapeW: 420, shapeH: Math.min(1000, Math.round(420 * aspect)) };
  }
}
