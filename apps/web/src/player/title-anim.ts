import type { TitleStyle, Transform } from "@framewright/engine-wasm";
import { IDENTITY_TRANSFORM } from "@framewright/engine-wasm";

/** Seconds a title takes to come on or go off (shorter on short titles). */
export const ANIM_SECS = 0.5;
/** Seconds per letter when typing on. */
export const TYPE_SECS_PER_LETTER = 0.05;

const easeOut = (x: number) => 1 - (1 - x) ** 3;
/** Overshoots a little past 1 before settling, for "pop". */
const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

function letters(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment) : Array.from(text);
}

/**
 * How an animated title looks `tIn` seconds after it starts and `tOut`
 * seconds before it ends (clip length `len`): an opacity factor, a transform
 * to use, and the text (shorter while typing on).
 */
export function animateTitle(
  style: TitleStyle,
  transform: Transform | undefined,
  tIn: number,
  tOut: number,
  len: number,
): { opacity: number; transform: Transform | undefined; style: TitleStyle } {
  const anim = style.animation ?? "none";
  if (anim === "none") return { opacity: 1, transform, style };
  const d = Math.max(1e-3, Math.min(ANIM_SECS, len / 3));
  const fin = Math.min(1, Math.max(0, tIn / d));
  const fout = Math.min(1, Math.max(0, tOut / d));
  const opacity = (anim === "type" ? 1 : easeOut(fin)) * easeOut(fout);
  const base = transform ?? IDENTITY_TRANSFORM;
  if (anim === "rise") {
    // Comes up from a little below, leaves upwards.
    const y = Math.round(-60 * (1 - easeOut(fin)) + 60 * (1 - easeOut(fout)));
    return { opacity, transform: { ...base, y: base.y + y }, style };
  }
  if (anim === "pop") {
    const s = fin < 1 ? 0.6 + 0.4 * easeOutBack(fin) : 0.9 + 0.1 * easeOut(fout);
    return { opacity, transform: { ...base, scale: Math.max(10, Math.round(base.scale * s)) }, style };
  }
  if (anim === "type") {
    const all = letters(style.text);
    const typing = Math.min(len * 0.6, all.length * TYPE_SECS_PER_LETTER);
    const n = typing <= 0 ? all.length : Math.min(all.length, Math.floor((tIn / typing) * all.length) + (tIn > 0 ? 1 : 0));
    return { opacity, transform, style: n >= all.length ? style : { ...style, text: all.slice(0, n).join("") } };
  }
  return { opacity, transform, style };
}
