import { IDENTITY_TRANSFORM, type Transform } from "@framewright/engine-wasm";

export type Corner = "top-right" | "top-left" | "bottom-right" | "bottom-left";
export type PipSize = "small" | "medium" | "large";
export type Split = "left" | "right" | "top" | "bottom" | "centre";

export interface PipPreset {
  id: string;
  label: string;
  group: string;
  make: (aspect: number) => Transform;
}

/** Picture size for each preset size, in thousandths of the frame. */
export const PIP_SCALE: Record<PipSize, number> = { small: 250, medium: 330, large: 450 };

/** Gap to the frame's edge, in thousandths of the frame width. */
export const PIP_MARGIN = 30;

/**
 * A corner inset: the clip shrunk to `scale` and pushed into `corner`,
 * `PIP_MARGIN` from both edges (the same number of pixels on each side, so
 * the vertical gap is scaled by the frame's width / height).
 */
export function cornerTransform(corner: Corner, scale: number, aspect: number): Transform {
  const s = scale / 1000;
  const m = PIP_MARGIN / 1000;
  const x = Math.round((0.5 - s / 2 - m) * 1000);
  const y = Math.round((0.5 - s / 2 - m * aspect) * 1000);
  return {
    ...IDENTITY_TRANSFORM,
    scale,
    x: corner.endsWith("left") ? -x : x,
    y: corner.startsWith("bottom") ? -y : y,
  };
}

/**
 * Split screen: the clip keeps its size but is cropped to the middle half
 * and moved into one half of the frame (or a centred box, for "centre").
 */
export function splitTransform(side: Split): Transform {
  switch (side) {
    case "left":
      return { ...IDENTITY_TRANSFORM, x: -250, cropLeft: 250, cropRight: 250 };
    case "right":
      return { ...IDENTITY_TRANSFORM, x: 250, cropLeft: 250, cropRight: 250 };
    case "top":
      return { ...IDENTITY_TRANSFORM, y: 250, cropTop: 250, cropBottom: 250 };
    case "bottom":
      return { ...IDENTITY_TRANSFORM, y: -250, cropTop: 250, cropBottom: 250 };
    case "centre":
      return { ...IDENTITY_TRANSFORM, scale: 600 };
  }
}

const CORNERS: [Corner, string][] = [
  ["top-right", "Top right"],
  ["top-left", "Top left"],
  ["bottom-right", "Bottom right"],
  ["bottom-left", "Bottom left"],
];
const SIZES: [PipSize, string][] = [
  ["small", "Small"],
  ["medium", "Medium"],
  ["large", "Large"],
];

export const PIP_PRESETS: readonly PipPreset[] = [
  ...SIZES.flatMap(([size, sizeLabel]) =>
    CORNERS.map(([corner, label]) => ({
      id: `${corner}-${size}`,
      label,
      group: `${sizeLabel} (${PIP_SCALE[size] / 10}%)`,
      make: (aspect: number) => cornerTransform(corner, PIP_SCALE[size], aspect),
    })),
  ),
  { id: "split-left", label: "Left half", group: "Split screen", make: () => splitTransform("left") },
  { id: "split-right", label: "Right half", group: "Split screen", make: () => splitTransform("right") },
  { id: "split-top", label: "Top half", group: "Split screen", make: () => splitTransform("top") },
  { id: "split-bottom", label: "Bottom half", group: "Split screen", make: () => splitTransform("bottom") },
  { id: "centre", label: "Centred box (60%)", group: "Split screen", make: () => splitTransform("centre") },
];

/** Presets by their group, in order. */
export function pipGroups(): [string, PipPreset[]][] {
  const out = new Map<string, PipPreset[]>();
  for (const p of PIP_PRESETS) out.set(p.group, [...(out.get(p.group) ?? []), p]);
  return [...out];
}
