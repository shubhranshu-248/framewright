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
];

/** The neutral look, to take a film look off again. */
export const NO_LOOK: Omit<FilmLook, "id" | "label" | "hint"> = { grade: { ...NEUTRAL_GRADE }, curves: flat, effects: NO_EFFECTS };
