import type { TitleParticles } from "@framewright/engine-wasm";

/**
 * Particles (8.14): snow, confetti, sparks, bubbles and dust drifting over
 * the frame. Nothing is simulated: every particle's place is worked out
 * from its number and the time, so any frame draws the same way in the
 * viewer and in an export, scrubbing included.
 */

export const PARTICLE_NAMES: Record<TitleParticles, string> = { none: "None", snow: "Snow", confetti: "Confetti", sparks: "Sparks", bubbles: "Bubbles", dust: "Dust" };

/** A steady pseudo-random number in [0, 1) for particle `i`, property `k`. */
export function rand(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const CONFETTI = ["#f0a63a", "#5fb4d6", "#e6e8eb", "#f4676c", "#45c486", "#e8cf52"];

/** Wrap `v` into [lo, hi). */
const wrap = (v: number, lo: number, hi: number) => lo + ((((v - lo) % (hi - lo)) + (hi - lo)) % (hi - lo));

export interface Particle {
  x: number;
  y: number;
  /** Radius (or half the long side for confetti), pixels. */
  size: number;
  alpha: number;
  rot: number;
  color: string;
}

/** Where every particle is `t` seconds in, in a `w` x `h` frame. */
export function particlesAt(kind: TitleParticles, count: number, color: string, t: number, w: number, h: number): Particle[] {
  const u = h / 1080;
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const r = (k: number) => rand(i, k);
    switch (kind) {
      case "snow": {
        const m = 20 * u;
        const speed = (40 + 90 * r(1)) * u;
        const y = wrap(r(4) * (h + 2 * m) + speed * t, -m, h + m);
        const x = wrap(r(0) * w + Math.sin(t * (0.6 + r(3)) + r(5) * 6.283) * 24 * u, -m, w + m);
        out.push({ x, y, size: (1.5 + 3.5 * r(2)) * u, alpha: 0.55 + 0.45 * r(6), rot: 0, color: color || "#ffffff" });
        break;
      }
      case "confetti": {
        const m = 30 * u;
        const speed = (120 + 160 * r(1)) * u;
        const y = wrap(r(4) * (h + 2 * m) + speed * t, -m, h + m);
        const x = wrap(r(0) * w + Math.sin(t * (1 + r(3)) + r(5) * 6.283) * 40 * u, -m, w + m);
        out.push({ x, y, size: (5 + 5 * r(2)) * u, alpha: 1, rot: r(7) * 6.283 + t * (2 + 4 * r(8)), color: color || CONFETTI[Math.floor(r(6) * CONFETTI.length)]! });
        break;
      }
      case "sparks": {
        const life = 0.8 + 1.4 * r(1);
        const phase = wrap(t / life + r(4), 0, 1);
        const rise = h * (0.25 + 0.45 * r(2));
        out.push({
          x: r(0) * w + (r(3) - 0.5) * 120 * u * phase,
          y: h + 10 * u - phase * rise,
          size: (1.2 + 2.6 * r(5)) * u,
          alpha: (1 - phase) * (0.6 + 0.4 * r(6)),
          rot: 0,
          color: color || (r(7) < 0.5 ? "#ffd27a" : "#ffb347"),
        });
        break;
      }
      case "bubbles": {
        const m = 40 * u;
        const speed = (30 + 70 * r(1)) * u;
        const size = (6 + 22 * r(2)) * u;
        const y = wrap(r(4) * (h + 2 * m) - speed * t, -m, h + m);
        const x = wrap(r(0) * w + Math.sin(t * (0.8 + r(3)) + r(5) * 6.283) * 18 * u, -m, w + m);
        out.push({ x, y, size, alpha: 0.35 + 0.35 * r(6), rot: 0, color: color || "#dff3ff" });
        break;
      }
      case "dust": {
        const m = 60 * u;
        const x = wrap(r(0) * w + (r(1) - 0.5) * 30 * u * t, -m, w + m);
        const y = wrap(r(4) * h + (r(3) - 0.6) * 20 * u * t, -m, h + m);
        const twinkle = 0.5 + 0.5 * Math.sin(t * (0.5 + r(7)) + r(8) * 6.283);
        out.push({ x, y, size: (8 + 42 * r(2)) * u, alpha: (0.08 + 0.22 * r(6)) * (0.5 + 0.5 * twinkle), rot: 0, color: color || "#fff3dc" });
        break;
      }
      default:
        return out;
    }
  }
  return out;
}

export function drawParticles(ctx: CanvasRenderingContext2D, kind: TitleParticles, count: number, color: string, t: number, w: number, h: number): void {
  if (kind === "none" || count <= 0) return;
  const ps = particlesAt(kind, count, color, t, w, h);
  ctx.save();
  ctx.shadowColor = "transparent";
  if (kind === "sparks") ctx.globalCompositeOperation = "lighter";
  for (const p of ps) {
    if (p.alpha <= 0.002) continue;
    ctx.globalAlpha = Math.min(1, p.alpha);
    if (kind === "confetti") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.rot * 1.7));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size, p.size, p.size * 2);
      ctx.restore();
    } else if (kind === "bubbles") {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * 0.12);
      ctx.stroke();
    } else if (kind === "dust") {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
      g.addColorStop(0, p.color);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    } else {
      if (kind === "sparks") {
        // A soft halo, then the bright core.
        ctx.globalAlpha = Math.min(1, p.alpha) * 0.35;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 3, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.globalAlpha = Math.min(1, p.alpha);
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    }
  }
  ctx.restore();
}
