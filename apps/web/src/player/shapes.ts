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

export const SHAPE_NAMES: Record<NonNullable<TitleStyle["shape"]>, string> = { none: "None", rect: "Box", ellipse: "Ellipse", line: "Line", arrow: "Arrow" };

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

/** Starting looks for the "+ Shape" menu; `aspect` is the frame's width over height. */
export function shapePreset(kind: "lower" | "box" | "circle" | "line" | "arrow", aspect: number): TitleStyle {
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
  }
}
