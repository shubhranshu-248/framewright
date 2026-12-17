import { isThroughEdit } from "./through-edit";
import { syncOffsets, syncText } from "./sync";
import { LABEL_COLOURS } from "./labels";
import type { TitleStyle } from "@framewright/engine-wasm";
import { clipColour } from "./labels";
import { knobX, KNOB_MIN_CLIP_PX, KNOB_PX } from "./fades";
import { SHAPE_NAMES } from "../player/shapes";
import { PARTICLE_NAMES } from "../player/particles";

/** A title clip's label: its first line, else its shape or particles. */
export function titleLabel(t: TitleStyle): string {
  if (t.text.trim()) return `T  ${t.text.split("\n")[0]}`;
  if (t.shape && t.shape !== "none") return `◆  ${SHAPE_NAMES[t.shape]}`;
  if (t.particles && t.particles !== "none") return `✦  ${PARTICLE_NAMES[t.particles]}`;
  return "T  ";
}
import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { frameAt, type Filmstrip } from "../state/timeline-media";
import { ROW_H, RULER_H, rows, rulerStep, span, xOf, type Viewport } from "./layout";
import { mediaOf } from "../player/media-index";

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
  title: string;
  adjust: string;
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
    title: v("--fw-track-title", "#b793e6"),
    adjust: v("--fw-track-adjust", "#8a8f98"),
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
  /** For a slip: how far (seconds) the media moves under the clip, shown on the ghost. */
  slip?: number;
  /** While dragging: how far it moved and where it lands, shown by the edge that moves. */
  readout?: { text: string; at: "start" | "end" };
  /** A fade knob being dragged: the clip stays put and shows the new fade. */
  fade?: { edge: "in" | "out"; secs: number };
}

export interface Scene {
  view: ProjectView;
  vp: Viewport;
  /** CSS pixels. */
  width: number;
  height: number;
  selected: string | null;
  /** Every selected clip (multi-select), drawn like `selected`. */
  also?: ReadonlySet<string>;
  target: string | null;
  names: ReadonlyMap<string, string>;
  /** Media ids of still pictures (their clips are not marked as freeze frames). */
  stills?: ReadonlySet<string>;
  /** Media ids that are compound clips' sequences. */
  compounds?: ReadonlySet<string>;
  ghost: Ghost | null;
  /** A snap line to show while dragging, in seconds. */
  snapAt: number | null;
  /** Pictures and waveforms by media id, when built. */
  strips?: ReadonlyMap<string, Filmstrip>;
  peaks?: ReadonlyMap<string, Uint8Array>;
  /** The timeline In and Out (seconds), either may be unset. */
  range?: { in: number | null; out: number | null };
}

const PEAK_RATE = 100;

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

  // Beats: short ticks along the foot of the ruler, when they are far enough apart to read.
  const beats = view.beats ?? [];
  if (beats.length > 1 && (flicksToSeconds(beats[1]! - beats[0]!) * vp.pxPerSec >= 4)) {
    ctx.save();
    ctx.fillStyle = theme.video;
    for (const b of beats) {
      const x = Math.round(xOf(vp, flicksToSeconds(b)));
      if (x < -2 || x > width + 2) continue;
      ctx.fillRect(x - 1, RULER_H - 4, 2, 4);
    }
    ctx.restore();
  }

  // Markers: a flag on the ruler with its name.
  const markers = view.markers ?? [];
  markers.forEach((m, i) => {
    const x = Math.round(xOf(vp, flicksToSeconds(m.at))) + 0.5;
    const next = markers[i + 1];
    const room = (next ? xOf(vp, flicksToSeconds(next.at)) : width) - x - 10;
    // A range marker also shades the ruler over its span, with a bar along the foot.
    const xEnd = m.length ? Math.round(xOf(vp, flicksToSeconds(m.at + m.length))) + 0.5 : x;
    if (xEnd < -120 || x > width + 6) return;
    // A review note that is done is drawn hollow; colours come from the marker.
    ctx.fillStyle = m.colour ? LABEL_COLOURS[m.colour].hex : theme.accent;
    ctx.strokeStyle = ctx.fillStyle;
    if (xEnd > x) {
      const a = Math.max(x, -2);
      const b = Math.min(xEnd, width + 2);
      ctx.globalAlpha = m.done ? 0.08 : 0.16;
      ctx.fillRect(a, 0, b - a, RULER_H);
      ctx.globalAlpha = m.done ? 0.5 : 0.9;
      ctx.fillRect(a, RULER_H - 3, b - a, 3);
      ctx.fillRect(xEnd - 1, RULER_H - 10, 1, 10);
    }
    ctx.globalAlpha = m.done ? 0.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x - 5, RULER_H - 10);
    ctx.lineTo(x + 5, RULER_H - 10);
    ctx.lineTo(x, RULER_H - 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(x - 0.5, RULER_H - 3, 1, 3);
    // The name gets the room up to the next marker, cut off cleanly.
    if (room > 16) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 6, 0, room, RULER_H);
      ctx.clip();
      ctx.fillText(m.note ? `${m.name} ✎` : m.name, x + 7, RULER_H - 12);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.muted;
  });

  // Lanes and clips.
  const sync = syncOffsets(scene.view);
  for (const row of rows(view)) {
    ctx.fillStyle = row.track.id === scene.target ? theme.laneTarget : theme.lane;
    ctx.fillRect(0, row.y, width, row.h);
    const colour = row.track.kind === "video" ? theme.video : theme.audio;
    row.track.clips.forEach((clip, i) => {
      const fading = scene.ghost?.clipId === clip.id ? scene.ghost.fade : undefined;
      const moving = scene.ghost?.clipId === clip.id && !fading;
      const prev = i > 0 ? row.track.clips[i - 1]! : null;
      const dissolves = (row.track.kind === "video" || row.track.kind === "audio") && !!prev && prev.start + prev.duration === clip.start;
      const s = span(clip);
      drawClip(ctx, theme, {
        x0: xOf(vp, s.start),
        x1: xOf(vp, s.end),
        y: row.y,
        tagged: !!clip.label,
        colour: clipColour(clip.label, clip.title ? theme.title : clip.adjustment ? theme.adjust : colour),
        label: clip.name || (clip.title ? titleLabel(clip.title) : clip.adjustment ? "Adjustment" : (scene.names.get(clip.media) ?? "clip")),
        badge: clip.freeze
          ? scene.stills?.has(clip.media) ? "" : "Freeze"
          : [scene.compounds?.has(clip.media) ? "▣ Compound" : "", badge(clip.opacity, clip.blend, clip.speed ?? 1000), clip.reversed ? "◀ Reverse" : "", clip.silent ? "No sound" : "", clip.muted ? "Muted" : "", clip.disabled ? "Off" : "", outOfSync(scene.view, sync.get(clip.id))].filter(Boolean).join("  "),
        selected: clip.id === scene.selected || !!scene.also?.has(clip.id),
        faded: moving || !!clip.disabled || !!row.track.hidden || !!row.track.locked || (row.track.kind === "audio" && !!row.track.muted),
        width,
        sourceIn: flicksToSeconds(clip.sourceIn),
        mirror: clip.reversed ? flicksToSeconds(mediaOf(scene.view, clip.media)?.duration ?? 0) : undefined,
        speed: clip.freeze ? 0 : (clip.speed ?? 1000) / 1000,
        keysPx: [...(clip.transformKeys ?? []), ...(clip.opacityKeys ?? []), ...(clip.volumeKeys ?? [])].map((k) => xOf(vp, flicksToSeconds(clip.start + (k.at - clip.sourceIn) / ((clip.speed ?? 1000) / 1000)))),
        pxPerSec: vp.pxPerSec,
        strip: row.track.kind === "video" ? scene.strips?.get(clip.media) : undefined,
        peaks: row.track.kind === "audio" || (!clip.silent && !clip.muted && !clip.freeze && !clip.title) ? scene.peaks?.get(clip.media) : undefined,
        fadeInPx: (fading?.edge === "in" ? fading.secs : flicksToSeconds(clip.fadeIn ?? 0)) * vp.pxPerSec,
        fadeOutPx: (fading?.edge === "out" ? fading.secs : flicksToSeconds(clip.fadeOut ?? 0)) * vp.pxPerSec,
        knobs: clip.id === scene.selected && !row.track.locked,
        gainDb: (clip.volumeMb ?? 0) / 100,
        dissolvePx: dissolves ? flicksToSeconds(clip.dissolve ?? 0) * vp.pxPerSec : 0,
        through: !!prev && !(dissolves && clip.dissolve) && isThroughEdit(prev, clip),
        accent: theme.accent,
      });
    });
  }

  // Where a dragged clip would land.
  const g = scene.ghost;
  if (g) {
    const row = rows(view).find((r) => r.track.id === g.trackId);
    if (row) {
      const x0 = xOf(vp, g.start);
      const x1 = xOf(vp, g.end);
      if (!g.fade) {
        ctx.strokeStyle = g.ok ? theme.accent : theme.error;
        ctx.lineWidth = 2;
        ctx.setLineDash(g.ok ? [] : [4, 3]);
        ctx.strokeRect(x0 + 1, row.y + 2, Math.max(2, x1 - x0 - 2), ROW_H - 4);
        ctx.setLineDash([]);
      }
      if (g.readout) {
        ctx.font = `600 11px ${theme.mono}`;
        const w = ctx.measureText(g.readout.text).width + 12;
        const ax = g.readout.at === "start" ? x0 : x1;
        // On the ruler, where it is always in view, kept on screen.
        const tx = Math.min(Math.max(2, ax - w / 2), width - w - 2);
        const ty = Math.max(0, (RULER_H - 18) / 2);
        ctx.fillStyle = "rgba(22,24,27,0.92)";
        ctx.fillRect(tx, ty, w, 18);
        ctx.strokeStyle = g.ok ? theme.accent : theme.error;
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 0.5, ty + 0.5, w - 1, 17);
        ctx.fillStyle = theme.text;
        ctx.textBaseline = "middle";
        ctx.fillText(g.readout.text, tx + 6, ty + 9.5);
        ctx.textBaseline = "alphabetic";
      }
      if (g.slip !== undefined) {
        // A slip shows how far the media moved under the clip.
        const label = `Slip ${g.slip > 0 ? "+" : g.slip < 0 ? "−" : "±"}${Math.abs(g.slip).toFixed(2)} s`;
        ctx.font = `600 11px ${theme.ui}`;
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = theme.accent;
        ctx.fillRect(x0 + 4, row.y + ROW_H - 22, w, 16);
        ctx.fillStyle = "#16181B";
        ctx.fillText(label, x0 + 9, row.y + ROW_H - 10);
      }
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
  if (scene.range) drawRange(ctx, scene.range, vp, width, height, theme);
  ctx.restore();
}

/** In/Out: a shaded band over every track when both are set, and a bracket on the ruler at each. */
function drawRange(
  ctx: CanvasRenderingContext2D,
  r: { in: number | null; out: number | null },
  vp: Viewport,
  width: number,
  height: number,
  theme: Theme,
): void {
  const xi = r.in === null ? null : Math.round(xOf(vp, r.in));
  const xo = r.out === null ? null : Math.round(xOf(vp, r.out));
  ctx.save();
  if (xi !== null && xo !== null && xo > xi) {
    const a = Math.max(-1, xi);
    const b = Math.min(width + 1, xo);
    if (b > a) {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = theme.accent;
      ctx.fillRect(a, RULER_H, b - a, height - RULER_H);
      ctx.globalAlpha = 0.55;
      ctx.fillRect(a, RULER_H - 3, b - a, 3);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.accent;
  for (const [x, dir] of [[xi, 1], [xo, -1]] as const) {
    if (x === null || x < -8 || x > width + 8) continue;
    ctx.fillRect(dir > 0 ? x : x - 2, 2, 2, RULER_H - 2);
    ctx.fillRect(dir > 0 ? x : x - 6, 2, 6, 2);
    ctx.fillRect(dir > 0 ? x : x - 6, RULER_H - 2, 6, 2);
  }
  ctx.restore();
}

/** Rows shorter than this show a video clip's pictures alone, without its waveform band. */
export const STRIP_WAVE_MIN_PX = 30;

/** "Out of sync +12f" for a linked clip that slid from its partner, else "". */
function outOfSync(view: ProjectView, off: number | undefined): string {
  return off ? `Out of sync ${syncText(view, off)}` : "";
}

function badge(opacity: number, blend: string, speed = 1000): string {
  const parts: string[] = [];
  if (opacity < 1000 || blend !== "normal") parts.push(blend === "normal" ? `${Math.round(opacity / 10)}%` : `${Math.round(opacity / 10)}% ${blend}`);
  if (speed !== 1000) parts.push(`${+(speed / 1000).toFixed(2)}×`);
  return parts.join(" ");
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
  /** Seconds into the file at the clip's left edge. */
  sourceIn: number;
  /** Reversed clips: the media's length; source times count back from it. */
  mirror?: number | undefined;
  /** Source seconds per timeline second. */
  speed: number;
  /** Where the clip's keyframes sit, in canvas x. */
  keysPx: number[];
  pxPerSec: number;
  strip?: Filmstrip | undefined;
  peaks?: Uint8Array | undefined;
  fadeInPx: number;
  fadeOutPx: number;
  gainDb: number;
  /** Width of the dissolve into this clip, 0 for a straight cut. */
  dissolvePx: number;
  accent: string;
  /** Has a colour label: a thicker colour bar along the top. */
  tagged?: boolean;
  /** Show the fade knobs (the selected clip). */
  knobs?: boolean;
  /** The cut into this clip changed nothing (a through edit): marked so it can be joined back. */
  through?: boolean;
}

/** Corner radius of a clip on the timeline, in CSS pixels. */
const CLIP_RADIUS = 5;

function drawClip(ctx: CanvasRenderingContext2D, theme: Theme, b: ClipBox): void {
  if (b.x1 < 0 || b.x0 > b.width) return;
  const x = Math.max(-2, b.x0);
  const w = Math.max(3, Math.min(b.width + 2, b.x1) - x);
  const y = b.y + 2;
  const h = ROW_H - 4;
  // Rounded like the clips of other editors; tiny clips stay square.
  const r = Math.max(0, Math.min(CLIP_RADIUS, w / 2 - 1, h / 2));
  const shape = (inset: number) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(0, r - inset));
    else ctx.rect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  };
  ctx.save();
  shape(0);
  ctx.clip();
  ctx.globalAlpha = b.faded ? 0.35 : 1;
  ctx.fillStyle = b.colour;
  ctx.globalAlpha *= 0.32;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = b.faded ? 0.35 : 1;
  if (b.strip && b.peaks) {
    // Pictures on top, the clip's own sound in a band underneath (when the row is tall enough).
    const band = h - 4 >= STRIP_WAVE_MIN_PX ? Math.round((h - 4) * 0.34) : 0;
    drawStrip(ctx, b, x, w, y + 3, h - 4 - band);
    if (band) drawPeaks(ctx, b, x, w, y + h - 1 - band, band);
  } else if (b.strip) drawStrip(ctx, b, x, w, y + 3, h - 4);
  else if (b.peaks) drawPeaks(ctx, b, x, w, y + 3, h - 4);
  drawFades(ctx, b, y + 3, h - 4);
  ctx.fillStyle = b.colour;
  ctx.fillRect(x, y, w, b.tagged ? 6 : 3);
  ctx.restore();
  ctx.globalAlpha = b.faded ? 0.35 : 1;
  ctx.strokeStyle = b.selected ? theme.accent : b.colour;
  ctx.lineWidth = b.selected ? 2 : 1;
  shape(b.selected ? 1 : 0.5);
  ctx.stroke();
  if (b.dissolvePx > 0) drawDissolve(ctx, theme, b, y, h);
  if (b.through) drawThrough(ctx, theme, b.x0, y, h);
  if (b.knobs && b.x1 - b.x0 >= KNOB_MIN_CLIP_PX) drawKnobs(ctx, theme, b);
  if (w > 24) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y, w - 8, h);
    ctx.clip();
    ctx.font = `600 12px ${theme.ui}`;
    ctx.textBaseline = "middle";
    // The name starts after the transition marker, so both stay readable.
    const lead = b.dissolvePx > 0 ? b.x0 + Math.max(8, b.dissolvePx) : x;
    const textX = Math.max(x, lead, 0) + 6;
    const textY = b.strip || b.peaks ? y + 11 : y + h / 2 + 1;
    if (b.strip || b.peaks) {
      // Keep the name readable over pictures.
      const tw = Math.min(ctx.measureText(b.label).width + 10, w - 4);
      ctx.fillStyle = "rgba(14,15,17,0.72)";
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(textX - 5, textY - 8, tw, 16, 4);
      else ctx.rect(textX - 5, textY - 8, tw, 16);
      ctx.fill();
    }
    // Over pictures the chip is dark in either theme, so the name is light there.
    ctx.fillStyle = b.strip || b.peaks ? "#f1f2f4" : theme.text;
    ctx.fillText(b.label, textX, textY);
    if (b.badge) {
      ctx.fillStyle = theme.muted;
      ctx.font = `10px ${theme.mono}`;
      const bw = ctx.measureText(b.badge).width;
      if (w > bw + ctx.measureText(b.label).width + 24) ctx.fillText(b.badge, x + w - bw - 6, textY);
    }
    ctx.restore();
  }
  // Keyframes: small diamonds along the bottom edge, inside the clip only.
  if (b.keysPx.length) {
    ctx.fillStyle = b.accent;
    ctx.strokeStyle = "rgba(22,24,27,0.9)";
    ctx.lineWidth = 1;
    const ky = y + h - 6;
    for (const kx of b.keysPx) {
      if (kx < b.x0 - 0.5 || kx > b.x1 + 0.5 || kx < -6 || kx > b.width + 6) continue;
      ctx.beginPath();
      ctx.moveTo(kx, ky - 4);
      ctx.lineTo(kx + 4, ky);
      ctx.lineTo(kx, ky + 4);
      ctx.lineTo(kx - 4, ky);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * The transition into this clip: a shaded band over its length with the
 * crossing lines editors use for a dissolve, so a cut with a transition
 * looks different from a straight cut at a glance.
 */
function drawDissolve(ctx: CanvasRenderingContext2D, theme: Theme, b: ClipBox, y: number, h: number): void {
  const x0 = b.x0;
  const x1 = b.x0 + Math.max(8, b.dissolvePx);
  if (x1 < 0 || x0 > b.width) return;
  ctx.save();
  ctx.fillStyle = "rgba(22,24,27,0.55)";
  ctx.fillRect(x0, y + 1, x1 - x0, h - 2);
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0 + 1, y + 2);
  ctx.lineTo(x1 - 1, y + h - 2);
  ctx.moveTo(x0 + 1, y + h - 2);
  ctx.lineTo(x1 - 1, y + 2);
  ctx.stroke();
  ctx.strokeRect(x0 + 0.75, y + 0.75, x1 - x0 - 1.5, h - 1.5);
  ctx.restore();
}

/** A through edit: a small "=" on the cut, as editors mark a cut that can be joined back. */
function drawThrough(ctx: CanvasRenderingContext2D, theme: Theme, x: number, y: number, h: number): void {
  const cy = y + h - 9;
  ctx.save();
  ctx.fillStyle = "rgba(22,24,27,0.75)";
  ctx.fillRect(x - 5, cy - 5, 10, 10);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(x - 3, cy - 2.5, 6, 1.5);
  ctx.fillRect(x - 3, cy + 1, 6, 1.5);
  ctx.restore();
}

/** Tile the clip with frames from its own source range. */
function drawStrip(ctx: CanvasRenderingContext2D, b: ClipBox, x: number, w: number, y: number, h: number): void {
  const strip = b.strip!;
  const tw = Math.max(8, h * strip.aspect);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  // Tiles are anchored to the clip's start so they do not swim on scroll.
  const first = Math.max(0, Math.floor((Math.max(0, x) - b.x0) / tw));
  for (let i = first; b.x0 + i * tw < Math.min(b.width, b.x1); i++) {
    const tx = b.x0 + i * tw;
    const v = b.sourceIn + ((tx + tw / 2 - b.x0) / b.pxPerSec) * b.speed;
    const frame = frameAt(strip, b.mirror === undefined ? v : b.mirror - v);
    if (frame) ctx.drawImage(frame, tx, y, tw, h);
  }
  ctx.restore();
}

/** Colour of waveform bars that would go over full scale (distort) at the clip's volume. */
export const CLIPPING_COLOUR = "#E5484D";

/**
 * One waveform column: its height as a share of the row (square root lifts
 * quiet passages so speech stays visible) and whether the loudest sample,
 * at the clip's volume, would go over full scale and distort.
 */
export function peakColumn(peak: number, gainDb: number): { height: number; clips: boolean } {
  const gain = gainDb <= -60 ? 0 : 10 ** (gainDb / 20);
  const level = (peak / 255) * gain;
  return { height: Math.min(1, Math.sqrt(level)), clips: peak > 0 && level >= 254 / 255 };
}

/** One bar per pixel column: the loudest peak in that slice of time; red where it would distort. */
function drawPeaks(ctx: CanvasRenderingContext2D, b: ClipBox, x: number, w: number, y: number, h: number): void {
  const peaks = b.peaks!;
  const mid = y + h / 2;
  ctx.fillStyle = b.colour;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * 0.85;
  const from = Math.max(0, Math.floor(x));
  const to = Math.min(b.width, Math.ceil(x + w));
  for (let px = from; px < to; px++) {
    const v0 = b.sourceIn + ((px - b.x0) / b.pxPerSec) * b.speed;
    const v1 = v0 + b.speed / b.pxPerSec;
    const [s0, s1] = b.mirror === undefined ? [v0, v1] : [b.mirror - v1, b.mirror - v0];
    let i0 = Math.floor(s0 * PEAK_RATE);
    const i1 = Math.max(i0 + 1, Math.ceil(s1 * PEAK_RATE));
    let m = 0;
    for (; i0 < i1 && i0 < peaks.length; i0++) if (i0 >= 0 && peaks[i0]! > m) m = peaks[i0]!;
    const col = peakColumn(m, b.gainDb);
    const bh = Math.max(1, col.height * h);
    if (col.clips) {
      ctx.fillStyle = CLIPPING_COLOUR;
      ctx.fillRect(px, mid - bh / 2, 1, bh);
      ctx.fillStyle = b.colour;
    } else ctx.fillRect(px, mid - bh / 2, 1, bh);
  }
  ctx.globalAlpha = prev;
}

/** The fade knobs: small squares on the top edge, at the end of each fade. */
function drawKnobs(ctx: CanvasRenderingContext2D, theme: Theme, b: ClipBox): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  for (const [edge, px] of [["in", b.fadeInPx], ["out", b.fadeOutPx]] as const) {
    const cx = knobX(edge, b.x0, b.x1, px);
    const x = Math.round(cx - KNOB_PX / 2) + 0.5;
    const y = b.y + 2.5;
    ctx.fillStyle = px >= 1 ? theme.accent : "#E6E8EB";
    ctx.fillRect(x, y, KNOB_PX, KNOB_PX);
    ctx.strokeStyle = "#16181B";
    ctx.strokeRect(x, y, KNOB_PX, KNOB_PX);
  }
  ctx.restore();
}

/** Shade the fade-in and fade-out as ramps, like most editors. */
function drawFades(ctx: CanvasRenderingContext2D, b: ClipBox, y: number, h: number): void {
  if (b.fadeInPx < 1 && b.fadeOutPx < 1) return;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 1;
  if (b.fadeInPx >= 1) {
    ctx.beginPath();
    ctx.moveTo(b.x0, y);
    ctx.lineTo(b.x0, y + h);
    ctx.lineTo(b.x0 + b.fadeInPx, y);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(b.x0, y + h);
    ctx.lineTo(b.x0 + b.fadeInPx, y);
    ctx.stroke();
  }
  if (b.fadeOutPx >= 1) {
    ctx.beginPath();
    ctx.moveTo(b.x1, y);
    ctx.lineTo(b.x1, y + h);
    ctx.lineTo(b.x1 - b.fadeOutPx, y);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(b.x1 - b.fadeOutPx, y);
    ctx.lineTo(b.x1, y + h);
    ctx.stroke();
  }
  ctx.restore();
}
