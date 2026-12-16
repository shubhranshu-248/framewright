import { NEUTRAL_GRADE, NO_EFFECTS, type ClipCurves, type ClipEffects, type Grade } from "@framewright/engine-wasm";

/**
 * Ready-made film looks (8.3): a grade, tone curves and effects applied
 * together as one undo step. Each is a starting point; every value stays
 * editable afterwards.
 */
export interface FilmLook {
  id: string;
  label: string;
  hint: string;
  grade: Grade;
  curves: ClipCurves;
  effects: ClipEffects;
}

const flat: ClipCurves = { master: [], red: [], green: [], blue: [] };

/** "#rrggbb" to 0..1000 per channel. */
function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => Math.round(v * 1000)) as [number, number, number];
}

/**
 * Duotone: the picture in two colours, `dark` for its shadows and `light`
 * for its highlights. The grade takes the colour out, a little contrast
 * keeps it punchy, and each channel's curve runs from the dark colour to
 * the light one, so every grey lands between the two.
 */
export function duotoneLook(dark: string, light: string): Omit<FilmLook, "id" | "label" | "hint"> {
  const d = channels(dark);
  const l = channels(light);
  const ramp = (k: 0 | 1 | 2): [number, number][] => [
    [0, d[k]],
    [1000, l[k]],
  ];
  return {
    grade: { ...NEUTRAL_GRADE, contrast: 1100, saturation: 0 },
    curves: { ...flat, red: ramp(0), green: ramp(1), blue: ramp(2) },
    effects: NO_EFFECTS,
  };
}

/** Half-width of the kept hue band, and the fade either side of it (degrees). */
export const POP_KEEP = 22;
export const POP_FADE = 18;

/** The hue (0..360) of "#rrggbb", or null for a grey that has none. */
export function hueOfHex(hex: string): number | null {
  const [r, g, b] = channels(hex).map((v) => v / 1000) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (max <= 0 || d / max < 0.08) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (((h * 60) % 360) + 360) % 360;
}

/**
 * Colour pop: the picture turns black and white except one colour, such as
 * a red coat. The hue-vs-saturation curve keeps the band around `hue`
 * (degrees) a little richer and drains every other hue, fading over
 * POP_FADE degrees so edges don't break up.
 */
export function colourPopLook(hue: number): Omit<FilmLook, "id" | "label" | "hint"> {
  const at = (deg: number) => Math.round(((((hue + deg) % 360) + 360) % 360) * (1000 / 360));
  const pts: [number, number][] = [
    [at(-POP_KEEP - POP_FADE), 0],
    [at(-POP_KEEP), 600],
    [at(POP_KEEP), 600],
    [at(POP_KEEP + POP_FADE), 0],
  ];
  pts.sort((a, b) => a[0] - b[0]);
  return {
    grade: { ...NEUTRAL_GRADE, contrast: 1080 },
    curves: { ...flat, hueSat: pts },
    effects: NO_EFFECTS,
  };
}

/** Ready colour pairs for duotone (dark, light). */
export const DUOTONES: readonly { id: string; label: string; dark: string; light: string }[] = [
  { id: "duo-pink", label: "Duotone: blue and pink", dark: "#1b1f6b", light: "#ff7ac8" },
  { id: "duo-teal", label: "Duotone: teal and orange", dark: "#0d3b47", light: "#ffb054" },
  { id: "duo-violet", label: "Duotone: violet and lime", dark: "#2b0f4c", light: "#d4ff5a" },
];

export const FILM_LOOKS: readonly FilmLook[] = [
  {
    id: "warm",
    label: "Warm film",
    hint: "Golden, soft blacks, a little grain",
    grade: { ...NEUTRAL_GRADE, contrast: 1050, saturation: 920, temperature: 180 },
    curves: { ...flat, master: [[0, 40], [250, 235], [750, 775], [1000, 965]] },
    effects: { ...NO_EFFECTS, vignette: 250, glow: 150, grain: 300 },
  },
  {
    id: "cool",
    label: "Cool night",
    hint: "Blue shadows and muted colour",
    grade: { ...NEUTRAL_GRADE, saturation: 820, temperature: -260 },
    curves: { ...flat, master: [[0, 25], [1000, 970]], blue: [[0, 70], [1000, 1000]] },
    effects: { ...NO_EFFECTS, vignette: 300, grain: 200 },
  },
  {
    id: "faded",
    label: "Faded print",
    hint: "Lifted blacks, low contrast, washed colour",
    grade: { ...NEUTRAL_GRADE, contrast: 900, saturation: 760 },
    curves: { ...flat, master: [[0, 95], [1000, 915]] },
    effects: { ...NO_EFFECTS, grain: 220 },
  },
  {
    id: "bleach",
    label: "Bleach bypass",
    hint: "Hard contrast, little colour",
    grade: { ...NEUTRAL_GRADE, contrast: 1250, saturation: 450 },
    curves: flat,
    effects: { ...NO_EFFECTS, sharpen: 150, vignette: 200, grain: 260 },
  },
  {
    id: "noir",
    label: "Noir",
    hint: "Black and white with deep shadows",
    grade: { ...NEUTRAL_GRADE, contrast: 1250, saturation: 0 },
    curves: { ...flat, master: [[0, 0], [250, 170], [750, 835], [1000, 1000]] },
    effects: { ...NO_EFFECTS, vignette: 450, grain: 400 },
  },
  {
    id: "dream",
    label: "Dreamy glow",
    hint: "Soft highlights that bloom",
    grade: { ...NEUTRAL_GRADE, saturation: 1050, temperature: 80 },
    curves: { ...flat, master: [[0, 35], [1000, 1000]] },
    effects: { ...NO_EFFECTS, glow: 650 },
  },
  {
    id: "oldfilm",
    label: "Old film",
    hint: "Sepia print with heavy grain and dark corners",
    grade: { ...NEUTRAL_GRADE, contrast: 1100, saturation: 0 },
    curves: { ...flat, master: [[0, 60], [1000, 930]], red: [[0, 70], [1000, 1000]], green: [[0, 45], [1000, 880]], blue: [[0, 20], [1000, 700]] },
    effects: { ...NO_EFFECTS, vignette: 550, grain: 650 },
  },
  {
    id: "nightvision",
    label: "Night vision",
    hint: "Green goggles look with bright noise",
    grade: { ...NEUTRAL_GRADE, contrast: 1200, saturation: 0, exposure: 300 },
    curves: { ...flat, red: [[0, 0], [1000, 260]], green: [[0, 40], [1000, 1000]], blue: [[0, 0], [1000, 220]] },
    effects: { ...NO_EFFECTS, vignette: 700, glow: 300, grain: 800 },
  },
  {
    id: "thermal",
    label: "Thermal camera",
    hint: "Heat-map colours: cold blue to hot yellow",
    grade: { ...NEUTRAL_GRADE, contrast: 1100, saturation: 0 },
    curves: {
      ...flat,
      red: [[0, 0], [350, 600], [600, 1000], [1000, 1000]],
      green: [[0, 0], [500, 80], [780, 750], [1000, 1000]],
      blue: [[0, 350], [300, 750], [550, 150], [800, 0], [1000, 850]],
    },
    effects: { ...NO_EFFECTS, blur: 40 },
  },
  ...DUOTONES.map((d) => ({ id: d.id, label: d.label, hint: "The picture in two colours, for posters and thumbnails", ...duotoneLook(d.dark, d.light) })),
];

/** The neutral look, to take a film look off again. */
export const NO_LOOK: Omit<FilmLook, "id" | "label" | "hint"> = { grade: { ...NEUTRAL_GRADE }, curves: flat, effects: NO_EFFECTS };
