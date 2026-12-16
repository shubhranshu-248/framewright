import type { TitleStyle } from "@framewright/engine-wasm";

/**
 * Shapes behind titles (8.14): a box, ring, line or arrow drawn under the
 * text, so one clip makes a lower third, a callout or a highlight. The
 * shape lines up with the text the way its alignment says: a left-aligned
 * title's shape starts just left of the text.
 */

export interface ShapeBox {
  left: number;
  top: number;
  w: number;
  h: number;
}

/** Where a title's shape sits in a `width` x `height` frame. */
export function shapeBox(style: TitleStyle, width: number, height: number): ShapeBox {
  const w = ((style.shapeW ?? 400) / 1000) * width;
  const h = ((style.shapeH ?? 120) / 1000) * height;
  const cx = (style.x / 1000) * width;
  const cy = (style.y / 1000) * height;
  const pad = Math.max(1, (style.size * height) / 1080) * 0.45;
  const align = style.align ?? "center";
  const left = align === "left" ? cx - pad : align === "right" ? cx + pad - w : cx - w / 2;
  return { left, top: cy - h / 2, w, h };
}

/** The arrow's outline: a shaft and a head pointing right, filling the box. */
export function arrowPoints(b: ShapeBox): [number, number][] {
  const head = Math.min(b.w * 0.4, b.h);
  const shaft = b.h * 0.38;
  const cy = b.top + b.h / 2;
  const neck = b.left + b.w - head;
  return [
    [b.left, cy - shaft / 2],
    [neck, cy - shaft / 2],
    [neck, b.top],
    [b.left + b.w, cy],
    [neck, b.top + b.h],
    [neck, cy + shaft / 2],
    [b.left, cy + shaft / 2],
  ];
}

export const SHAPE_NAMES: Record<NonNullable<TitleStyle["shape"]>, string> = { none: "None", rect: "Box", ellipse: "Ellipse", line: "Line", arrow: "Arrow", progress: "Progress bar", bars: "Cinema bars" };

export function hasShape(style: TitleStyle): boolean {
  return !!style.shape && style.shape !== "none";
}

export function drawShape(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  if (!hasShape(style)) return;
  const b = shapeBox(style, width, height);
  const sw = ((style.shapeStroke ?? 0) * height) / 1080;
  const fill = style.shapeFill ?? "#f0a63a";
  const edge = style.shapeStrokeColor ?? "#ffffff";
  ctx.save();
  ctx.shadowColor = "transparent";
  if (style.shape === "progress") {
    drawProgress(ctx, style, b, height);
    ctx.restore();
    return;
  }
  if (style.shape === "bars") {
    const h = barHeight(style, height);
    ctx.fillStyle = fill || "#000000";
    ctx.fillRect(0, 0, width, h);
    ctx.fillRect(0, height - h, width, h);
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (style.shape === "line") {
    const cy = b.top + b.h / 2;
    ctx.moveTo(b.left, cy);
    ctx.lineTo(b.left + b.w, cy);
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2, sw || Math.max(2, b.h));
    ctx.strokeStyle = sw ? edge : fill || edge;
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (style.shape === "rect") {
    const r = ((style.radius ?? 0) / 100) * (Math.min(b.w, b.h) / 2);
    ctx.roundRect(b.left, b.top, b.w, b.h, r);
  } else if (style.shape === "ellipse") {
    ctx.ellipse(b.left + b.w / 2, b.top + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
  } else if (style.shape === "arrow") {
    arrowPoints(b).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (sw > 0) {
    ctx.lineJoin = "round";
    ctx.lineWidth = sw;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The bar's pieces: one per chapter, split at `ticks` (fractions of the bar)
 * with a small gap, each with how much of it is filled at `progress`.
 */
export function progressSegments(progress: number, ticks: readonly number[], gap: number): { from: number; to: number; filled: number }[] {
  const cuts = [0, ...ticks.filter((t) => t > 0 && t < 1).sort((a, b) => a - b), 1];
  const out: { from: number; to: number; filled: number }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i]! + (i > 0 ? gap / 2 : 0);
    const to = cuts[i + 1]! - (i + 2 < cuts.length ? gap / 2 : 0);
    if (to <= from) continue;
    const p = Math.min(1, Math.max(0, progress));
    out.push({ from, to, filled: Math.min(to, Math.max(from, p)) });
  }
  return out;
}

/** A progress bar: the unfilled track in the outline colour (dimmed), the played part in the fill colour. */
function drawProgress(ctx: CanvasRenderingContext2D, style: TitleStyle, b: ShapeBox, height: number): void {
  const fill = style.shapeFill || "#f0a63a";
  const track = style.shapeStrokeColor || "#ffffff";
  const r = ((style.radius ?? 0) / 100) * (b.h / 2);
  const gap = Math.min(0.02, (4 * height) / 1080 / Math.max(1, b.w));
  for (const s of progressSegments(style.progress ?? 0, style.progressTicks ?? [], gap)) {
    const x0 = b.left + s.from * b.w;
    const x1 = b.left + s.to * b.w;
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = track;
    ctx.beginPath();
    ctx.roundRect(x0, b.top, x1 - x0, b.h, r);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (s.filled > s.from) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x0, b.top, (s.filled - s.from) * b.w, b.h, r);
      ctx.fill();
    }
  }
}

/** Cinema bars: each bar's height in pixels (shapeH is thousandths of the frame height, at most half). */
export function barHeight(style: TitleStyle, height: number): number {
  return (Math.min(500, Math.max(0, style.shapeH ?? 0)) / 1000) * height;
}

/** Bar height (thousandths of the frame height, per bar) that leaves a `ratio` wide picture in a frame `aspect` wide. */
export function barsFor(ratio: number, aspect: number): number {
  return Math.max(0, Math.round(((1 - aspect / ratio) / 2) * 1000));
}

/** Starting looks for the "+ Shape" menu; `aspect` is the frame's width over height. */
export function shapePreset(kind: "lower" | "box" | "circle" | "line" | "arrow" | "progress" | "bars" | "subscribe" | "follow", aspect: number): TitleStyle {
  const base: TitleStyle = { text: "", size: 56, color: "#ffffff", x: 500, y: 500, backdrop: false, shadow: 0, shapeStroke: 0, shapeStrokeColor: "#f0a63a", radius: 0 };
  switch (kind) {
    case "lower":
      return { ...base, text: "Name Surname", align: "left", weight: 600, x: 80, y: 840, shape: "rect", shapeW: 420, shapeH: 110, shapeFill: "#16181b", radius: 14 };
    case "box":
      return { ...base, shape: "rect", shapeW: 360, shapeH: 360, shapeFill: "", shapeStroke: 8, radius: 8 };
    case "circle":
      return { ...base, shape: "ellipse", shapeW: 220, shapeH: Math.min(1000, Math.round(220 * aspect)), shapeFill: "", shapeStroke: 8 };
    case "line":
      return { ...base, shape: "line", shapeW: 400, shapeH: 10, shapeFill: "", shapeStroke: 8 };
    case "arrow":
      return { ...base, shape: "arrow", shapeW: 240, shapeH: 140, shapeFill: "#f0a63a" };
    case "progress":
      return { ...base, shape: "progress", y: 985, shapeW: 1000, shapeH: 12, shapeFill: "#f0a63a", shapeStrokeColor: "#ffffff", radius: 0 };
    case "bars":
      return { ...base, shape: "bars", shapeW: 1000, shapeH: barsFor(2.39, aspect), shapeFill: "#000000" };
    // Calls to action: a bold pill that pops in near the bottom.
    case "subscribe":
      return { ...base, text: "SUBSCRIBE", size: 64, weight: 800, align: "center", y: 820, shape: "rect", shapeW: 300, shapeH: 110, shapeFill: "#e5484d", radius: 100, animation: "pop" };
    case "follow":
      return { ...base, text: "Follow @yourname", size: 54, weight: 700, align: "center", y: 820, shape: "rect", shapeW: 420, shapeH: 100, shapeFill: "#16181b", shapeStroke: 4, shapeStrokeColor: "#f0a63a", radius: 100, animation: "bounce" };
  }
}

/** How long an end screen lasts (YouTube allows 5 to 20 seconds). */
export const END_SCREEN_SECS = 20;

/**
 * An end screen: a thank-you heading, two framed spaces for videos to watch
 * next (drop clips under them), and a subscribe button. Side by side on wide
 * pictures, stacked on tall ones.
 */
export function endScreenStyles(aspect: number): TitleStyle[] {
  const base: TitleStyle = { text: "", size: 56, color: "#ffffff", x: 500, y: 500, backdrop: false, shadow: 40, shapeStroke: 0, shapeStrokeColor: "#f0a63a", radius: 0 };
  const wide = aspect >= 1;
  const w = wide ? 380 : 800;
  // A 16:9 frame: its height in thousandths of the picture height.
  const h = Math.min(1000, Math.round(w * aspect * (9 / 16)));
  const frame = (x: number, y: number): TitleStyle => ({ ...base, text: "Watch next", size: 44, weight: 600, x, y, shape: "rect", shapeW: w, shapeH: h, shapeFill: "", shapeStroke: 6, radius: 18, animation: "fade" });
  return [
    { ...base, text: "Thanks for watching!", size: wide ? 84 : 72, weight: 800, y: wide ? 150 : 130, animation: "rise" },
    ...(wide ? [frame(290, 500), frame(710, 500)] : [frame(500, 370), frame(500, 640)]),
    { ...shapePreset("subscribe", aspect), y: wide ? 840 : 880 },
  ];
}
