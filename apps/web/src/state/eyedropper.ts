/**
 * Pick a colour from anywhere on screen (the program viewer, a source
 * frame, a logo) with the browser's eyedropper. Chrome and Edge have it;
 * elsewhere the button is not shown.
 */

interface EyeDropperLike {
  open(options?: { signal?: AbortSignal }): Promise<{ sRGBHex: string }>;
}

type EyeDropperCtor = new () => EyeDropperLike;

function ctor(): EyeDropperCtor | null {
  const w = globalThis as unknown as { EyeDropper?: EyeDropperCtor };
  return typeof w.EyeDropper === "function" ? w.EyeDropper : null;
}

export function canPickColour(): boolean {
  return ctor() !== null;
}

/** "#rrggbb" in lower case from what the eyedropper gives ("#RRGGBB" or "rgb(r, g, b)"). */
export function normaliseHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v);
  if (rgb) return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
  return null;
}

/** The picked colour, or null when the person pressed Esc or the browser has no eyedropper. */
export async function pickScreenColour(): Promise<string | null> {
  const E = ctor();
  if (!E) return null;
  try {
    const { sRGBHex } = await new E().open();
    return normaliseHex(sRGBHex);
  } catch {
    return null;
  }
}
