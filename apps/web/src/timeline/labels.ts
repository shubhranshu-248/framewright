import type { ClipLabel } from "@framewright/engine-wasm";

/** How each clip colour label looks on the timeline and in menus. */
export const LABEL_COLOURS: Record<ClipLabel, { hex: string; name: string }> = {
  red: { hex: "#E5484D", name: "Red" },
  orange: { hex: "#F76B15", name: "Orange" },
  yellow: { hex: "#F5D90A", name: "Yellow" },
  green: { hex: "#46A758", name: "Green" },
  cyan: { hex: "#5FB4D6", name: "Cyan" },
  blue: { hex: "#3E63DD", name: "Blue" },
  purple: { hex: "#8E4EC6", name: "Purple" },
  pink: { hex: "#D6409F", name: "Pink" },
};

/** The colour a clip is drawn in: its label's when it has one. */
export function clipColour(label: ClipLabel | undefined, fallback: string): string {
  return label ? LABEL_COLOURS[label].hex : fallback;
}
