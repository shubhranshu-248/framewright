import type { ProjectView } from "@framewright/engine-wasm";
import { ROW_H, RULER_H, rows, rulerStep, span, xOf, type Viewport } from "./layout";

/**
 * Canvas renderer for the timeline (P3-04). One 2D canvas, drawn only when
 * something changes (project, zoom, scroll, selection, a drag); Chrome
 * rasterises 2D canvases on the GPU. The playhead is a separate element
 * moved with a transform so playback never redraws the clips.
 */
export interface Theme {
  bg: string;
  lane: string;
  laneTarget: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  video: string;
  audio: string;
  error: string;
  mono: string;
  ui: string;
}

export function readTheme(el: Element): Theme {
  const s = getComputedStyle(el);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    bg: v("--fw-bg", "#16181b"),
    lane: v("--fw-surface", "#23262b"),
    laneTarget: v("--fw-raised", "#2c3036"),
    border: v("--fw-border", "#3a3f46"),
    text: v("--fw-text", "#e6e8eb"),
    muted: v("--fw-text-muted", "#9ba1aa"),
    accent: v("--fw-accent", "#f0a63a"),
    video: v("--fw-track-video", "#5fb4d6"),
    audio: v("--fw-track-audio", "#6fc593"),
    error: v("--fw-error", "#f4676c"),
    mono: v("--fw-font-mono", "monospace"),
    ui: v("--fw-font-ui", "sans-serif"),
  };
}

/** A clip being moved or trimmed: drawn where it would land. */
export interface Ghost {
  clipId: string;
  trackId: string;
  start: number;
  end: number;
  ok: boolean;
}

export interface Scene {
  view: ProjectView;
  vp: Viewport;
  /** CSS pixels. */
  width: number;
  height: number;
  selected: string | null;
  target: string | null;
  names: ReadonlyMap<string, string>;
  ghost: Ghost | null;
  /** A snap line to show while dragging, in seconds. */
  snapAt: number | null;
}

export function formatRulerLabel(secs: number, step: number, fps: number): string {
  const whole = Math.floor(secs + 1e-6);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const base = m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
  if (step >= 1) return base;
  const f = Math.round((secs - whole) * fps);
  return f === 0 ? base : `${m > 0 ? `${m}:${String(s).padStart(2, "0")}` : s}:${String(f).padStart(2, "0")}`;
}

export function draw(ctx: CanvasRenderingContext2D, scene: Scene, theme: Theme): void {
  const { view, vp, width, height } = scene;
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  // Ruler.
  const fps = view.fpsNum / view.fpsDen;
  const step = rulerStep(view, vp.pxPerSec);
  const minor = step / 5;
  ctx.strokeStyle = theme.border;
  ctx.fillStyle = theme.muted;
  ctx.font = `10px ${theme.mono}`;
  ctx.textBaseline = "top";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_H - 0.5);
  ctx.lineTo(width, RULER_H - 0.5);
  const first = Math.floor(vp.scroll / minor) * minor;
  const last = vp.scroll + width / vp.pxPerSec;
  for (let i = 0, t = first; t <= last + minor; i++, t = first + i * minor) {
    const x = Math.round(xOf(vp, t)) + 0.5;
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ctx.moveTo(x, major ? 4 : RULER_H - 5);
    ctx.lineTo(x, RULER_H);
    if (major) ctx.fillText(formatRulerLabel(t, step, fps), x + 3, 4);
  }
  ctx.stroke();

  // Lanes and clips.
  for (const row of rows(view)) {
    ctx.fillStyle = row.track.id === scene.target ? theme.laneTarget : theme.lane;
    ctx.fillRect(0, row.y, width, row.h);
    const colour = row.track.kind === "video" ? theme.video : theme.audio;
    for (const clip of row.track.clips) {
      const moving = scene.ghost?.clipId === clip.id;
      const s = span(clip);
      drawClip(ctx, theme, {
        x0: xOf(vp, s.start),
        x1: xOf(vp, s.end),
        y: row.y,
        colour,
        label: scene.names.get(clip.media) ?? "clip",
        badge: clip.opacity < 1000 || clip.blend !== "normal" ? badge(clip.opacity, clip.blend) : "",
        selected: clip.id === scene.selected,
        faded: moving,
        width,
      });
    }
  }

  // Where a dragged clip would land.
  const g = scene.ghost;
  if (g) {
    const row = rows(view).find((r) => r.track.id === g.trackId);
    if (row) {
      const x0 = xOf(vp, g.start);
      const x1 = xOf(vp, g.end);
      ctx.strokeStyle = g.ok ? theme.accent : theme.error;
      ctx.lineWidth = 2;
      ctx.setLineDash(g.ok ? [] : [4, 3]);
      ctx.strokeRect(x0 + 1, row.y + 2, Math.max(2, x1 - x0 - 2), ROW_H - 4);
      ctx.setLineDash([]);
    }
  }
  if (scene.snapAt !== null) {
    const x = Math.round(xOf(vp, scene.snapAt)) + 0.5;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(x, RULER_H);
    ctx.lineTo(x, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function badge(opacity: number, blend: string): string {
  const pct = `${Math.round(opacity / 10)}%`;
  return blend === "normal" ? pct : `${pct} ${blend}`;
}

interface ClipBox {
  x0: number;
  x1: number;
  y: number;
  colour: string;
  label: string;
  badge: string;
  selected: boolean;
  faded: boolean;
  width: number;
}

function drawClip(ctx: CanvasRenderingContext2D, theme: Theme, b: ClipBox): void {
  if (b.x1 < 0 || b.x0 > b.width) return;
  const x = Math.max(-2, b.x0);
  const w = Math.max(3, Math.min(b.width + 2, b.x1) - x);
  const y = b.y + 2;
  const h = ROW_H - 4;
  ctx.globalAlpha = b.faded ? 0.35 : 1;
  ctx.fillStyle = b.colour;
  ctx.globalAlpha *= 0.32;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = b.faded ? 0.35 : 1;
  ctx.fillStyle = b.colour;
  ctx.fillRect(x, y, w, 3);
  ctx.strokeStyle = b.selected ? theme.accent : b.colour;
  ctx.lineWidth = b.selected ? 2 : 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (w > 24) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y, w - 8, h);
    ctx.clip();
    ctx.fillStyle = theme.text;
    ctx.font = `12px ${theme.ui}`;
    ctx.textBaseline = "middle";
    const textX = Math.max(x, 0) + 6;
    ctx.fillText(b.label, textX, y + h / 2 + 1);
    if (b.badge) {
      ctx.fillStyle = theme.muted;
      ctx.font = `10px ${theme.mono}`;
      const bw = ctx.measureText(b.badge).width;
      if (w > bw + ctx.measureText(b.label).width + 24) ctx.fillText(b.badge, x + w - bw - 6, y + h / 2 + 1);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
