import { create } from "zustand";
import type { TitleAnimation, TitleStyle } from "@framewright/engine-wasm";

/**
 * Brand kit (8.9): title and caption looks and colours the user keeps
 * across every project on this device. Saved in local storage; can be
 * exported to a file and imported on another machine.
 */

/** A title's look without its words. */
export type TitleLook = Omit<TitleStyle, "text" | "wordsShown" | "activeWord" | "lettersAt" | "particlesAt" | "spectrum">;

export interface BrandStyle {
  name: string;
  look: TitleLook;
}

export interface BrandKit {
  styles: BrandStyle[];
  /** "#rrggbb", lower case. */
  colours: string[];
}

export const MAX_STYLES = 24;
export const MAX_COLOURS = 12;
const KEY = "fw.brandKit";

const FONTS = new Set(["sans", "serif", "mono"]);
const ALIGNS = new Set(["left", "center", "right"]);
const ANIMS = new Set<TitleAnimation>(["none", "fade", "rise", "pop", "type", "words", "karaoke", "letters", "roll", "bounce", "wiggle", "slide", "marker", "scramble", "spin", "zoom", "flicker", "crawl"]);
const PARTICLES = new Set(["none", "snow", "confetti", "sparks", "bubbles", "dust", "rain", "leaks"]);
const SHAPES = new Set(["none", "rect", "ellipse", "line", "arrow"]);
const VISUALS = new Set(["none", "bars", "mirror", "wave", "ring"]);
const PATHS = new Set(["none", "arc", "wave", "circle"]);
const HEX = /^#[0-9a-f]{6}$/;

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : undefined;

/** The look of a title: everything but its text (and the drawing-only fields). */
export function lookOf(style: TitleStyle): TitleLook {
  const { text: _text, wordsShown: _w, activeWord: _a, lettersAt: _l, particlesAt: _p, spectrum: _s, ...look } = style;
  return look;
}

/** A look from untrusted data (an imported file), or null when it is not one. Values are clamped to the engine's ranges. */
export function cleanLook(v: unknown): TitleLook | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const size = num(o.size, 8, 400);
  const x = num(o.x, 0, 1000);
  const y = num(o.y, 0, 1000);
  const color = typeof o.color === "string" ? o.color.toLowerCase() : "";
  if (size === undefined || x === undefined || y === undefined || !HEX.test(color)) return null;
  const look: TitleLook = { size, x, y, color, backdrop: o.backdrop === true };
  if (typeof o.font === "string" && FONTS.has(o.font)) look.font = o.font as TitleLook["font"];
  const weight = num(o.weight, 300, 900);
  if (weight !== undefined) look.weight = Math.round(weight / 100) * 100;
  if (typeof o.align === "string" && ALIGNS.has(o.align)) look.align = o.align as TitleLook["align"];
  const outline = num(o.outline, 0, 40);
  if (outline !== undefined) look.outline = outline;
  if (typeof o.animation === "string" && ANIMS.has(o.animation as TitleAnimation)) look.animation = o.animation as TitleAnimation;
  if (typeof o.color2 === "string" && (o.color2 === "" || HEX.test(o.color2.toLowerCase()))) look.color2 = o.color2.toLowerCase();
  if (typeof o.outlineColor === "string" && HEX.test(o.outlineColor.toLowerCase())) look.outlineColor = o.outlineColor.toLowerCase();
  const shadow = num(o.shadow, 0, 100);
  if (shadow !== undefined) look.shadow = shadow;
  if (typeof o.shape === "string" && SHAPES.has(o.shape)) look.shape = o.shape as TitleLook["shape"];
  const sw = num(o.shapeW, 0, 1000);
  if (sw !== undefined) look.shapeW = sw;
  const sh = num(o.shapeH, 0, 1000);
  if (sh !== undefined) look.shapeH = sh;
  if (typeof o.shapeFill === "string" && (o.shapeFill === "" || HEX.test(o.shapeFill.toLowerCase()))) look.shapeFill = o.shapeFill.toLowerCase();
  const stroke = num(o.shapeStroke, 0, 40);
  if (stroke !== undefined) look.shapeStroke = stroke;
  if (typeof o.shapeStrokeColor === "string" && HEX.test(o.shapeStrokeColor.toLowerCase())) look.shapeStrokeColor = o.shapeStrokeColor.toLowerCase();
  const radius = num(o.radius, 0, 100);
  if (radius !== undefined) look.radius = radius;
  if (typeof o.particles === "string" && PARTICLES.has(o.particles)) look.particles = o.particles as TitleLook["particles"];
  const pc = num(o.particleCount, 1, 500);
  if (pc !== undefined) look.particleCount = pc;
  if (typeof o.visual === "string" && VISUALS.has(o.visual)) look.visual = o.visual as TitleLook["visual"];
  if (typeof o.visualColor === "string" && (o.visualColor === "" || HEX.test(o.visualColor.toLowerCase()))) look.visualColor = o.visualColor.toLowerCase();
  if (typeof o.particleColor === "string" && (o.particleColor === "" || HEX.test(o.particleColor.toLowerCase()))) look.particleColor = o.particleColor.toLowerCase();
  if (typeof o.path === "string" && PATHS.has(o.path)) look.path = o.path as TitleLook["path"];
  const bend = num(o.bend, -100, 100);
  if (bend !== undefined) look.bend = bend;
  return look;
}

/** A kit from untrusted data: bad entries are dropped, names trimmed and made unique, lists capped. */
export function cleanKit(v: unknown): BrandKit {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const styles: BrandStyle[] = [];
  const names = new Set<string>();
  for (const s of Array.isArray(o.styles) ? o.styles : []) {
    const e = (s ?? {}) as Record<string, unknown>;
    const name = typeof e.name === "string" ? e.name.trim().slice(0, 40) : "";
    const look = cleanLook(e.look);
    if (!name || !look || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    styles.push({ name, look });
    if (styles.length >= MAX_STYLES) break;
  }
  const colours: string[] = [];
  for (const c of Array.isArray(o.colours) ? o.colours : []) {
    const hex = typeof c === "string" ? c.toLowerCase() : "";
    if (HEX.test(hex) && !colours.includes(hex)) colours.push(hex);
    if (colours.length >= MAX_COLOURS) break;
  }
  return { styles, colours };
}

/** Add or replace (by name, ignoring case) a style; newest first. */
export function withStyle(kit: BrandKit, name: string, look: TitleLook): BrandKit {
  const n = name.trim().slice(0, 40);
  if (!n) return kit;
  const rest = kit.styles.filter((s) => s.name.toLowerCase() !== n.toLowerCase());
  return { ...kit, styles: [{ name: n, look }, ...rest].slice(0, MAX_STYLES) };
}

export function withColour(kit: BrandKit, colour: string): BrandKit {
  const hex = colour.toLowerCase();
  if (!HEX.test(hex) || kit.colours.includes(hex)) return kit;
  return { ...kit, colours: [...kit.colours, hex].slice(-MAX_COLOURS) };
}

function load(): BrandKit {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? cleanKit(JSON.parse(raw)) : { styles: [], colours: [] };
  } catch {
    return { styles: [], colours: [] };
  }
}

function save(kit: BrandKit): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(kit));
  } catch {
    // Storage full or blocked: the kit still works for this session.
  }
}

interface KitStore extends BrandKit {
  saveStyle(name: string, look: TitleLook): void;
  removeStyle(name: string): void;
  addColour(hex: string): void;
  removeColour(hex: string): void;
  /** Merge a kit file in; returns how many styles and colours it brought. */
  importKit(json: string): { styles: number; colours: number };
  exportKit(): string;
}

export const useBrandKit = create<KitStore>((set, get) => {
  const update = (kit: BrandKit) => {
    save(kit);
    set(kit);
  };
  const kit = (): BrandKit => ({ styles: get().styles, colours: get().colours });
  return {
    ...load(),
    saveStyle: (name, look) => update(withStyle(kit(), name, look)),
    removeStyle: (name) => update({ ...kit(), styles: kit().styles.filter((s) => s.name !== name) }),
    addColour: (hex) => update(withColour(kit(), hex)),
    removeColour: (hex) => update({ ...kit(), colours: kit().colours.filter((c) => c !== hex) }),
    importKit: (json) => {
      const incoming = cleanKit(JSON.parse(json));
      let next = kit();
      for (const s of [...incoming.styles].reverse()) next = withStyle(next, s.name, s.look);
      for (const c of incoming.colours) next = withColour(next, c);
      update(next);
      return { styles: incoming.styles.length, colours: incoming.colours.length };
    },
    exportKit: () => JSON.stringify({ framewrightBrandKit: 1, ...kit() }, null, 2),
  };
});
