import type { TitleStyle } from "@framewright/engine-wasm";

/**
 * Titles are drawn with the 2D canvas text engine (proper shaping for every
 * script, including Devanagari) into a transparent frame-sized canvas, which
 * the compositor then blends like any other layer. Each look is drawn once
 * and reused while it stays on screen.
 */
const cache = new Map<string, HTMLCanvasElement>();
const CACHE_MAX = 16;

export function titleFont(style: TitleStyle, frameHeight: number): string {
  const px = Math.max(1, Math.round((style.size * frameHeight) / 1080));
  return `600 ${px}px "Space Grotesk", "Noto Sans Devanagari", system-ui, sans-serif`;
}

export function renderTitle(style: TitleStyle, width: number, height: number): HTMLCanvasElement {
  const key = `${width}x${height}|${JSON.stringify(style)}`;
  const hit = cache.get(key);
  if (hit) {
    // Keep recently used titles at the back of the eviction order.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) drawTitle(ctx, style, width, height);
  cache.set(key, canvas);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return canvas;
}

export function drawTitle(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  const lines = style.text.split("\n");
  ctx.font = titleFont(style, height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const px = Math.max(1, (style.size * height) / 1080);
  const lineH = px * 1.2;
  const cx = (style.x / 1000) * width;
  const cy = (style.y / 1000) * height;
  const top = cy - (lineH * (lines.length - 1)) / 2;
  if (style.backdrop) {
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = px * 0.45;
    const padY = px * 0.25;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.beginPath();
    ctx.roundRect(cx - w / 2 - padX, top - lineH / 2 - padY, w + padX * 2, lineH * lines.length + padY * 2, px * 0.15);
    ctx.fill();
  } else {
    // A soft shadow keeps plain text readable on bright footage.
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = px * 0.12;
    ctx.shadowOffsetY = px * 0.04;
  }
  ctx.fillStyle = style.color;
  lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
  ctx.shadowColor = "transparent";
}
