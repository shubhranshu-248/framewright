import { create } from "zustand";
import { NEUTRAL_GRADE, NO_EFFECTS, type ClipView, type Look } from "@framewright/engine-wasm";

/**
 * Stills gallery (8.12): a grabbed frame together with the clip's whole look
 * (grade, curves, effects, qualifier, LUT). Apply a still to other clips to
 * match them, or wipe it against the live picture to compare. Kept in local
 * storage on this device, across projects.
 */

export interface Still {
  id: string;
  name: string;
  /** JPEG data URL of the graded frame. */
  image: string;
  look: Look;
  /** When it was grabbed, ms since 1970. */
  at: number;
}

export const MAX_STILLS = 40;
/** Longest side of a still's picture, in pixels. */
export const STILL_WIDTH = 640;
const KEY = "fw.gallery";

const STRAIGHT = { master: [], red: [], green: [], blue: [], hueHue: [], hueSat: [], hueLum: [] };

/** Everything that makes up a clip's look, with defaults for what was never set. */
export function lookOf(clip: ClipView): Look {
  return {
    grade: { ...NEUTRAL_GRADE, ...clip.grade },
    curves: { ...STRAIGHT, ...clip.curves },
    effects: { ...NO_EFFECTS, ...clip.effects },
    qualifier: clip.qualifier ?? null,
    lut: clip.lut ?? "",
    lutMix: clip.lut ? (clip.lutMix ?? 1000) : 1000,
  };
}

/**
 * The look as this project can take it: a LUT the project does not have
 * (the still came from another project) is left out, and `lostLut` says so.
 */
export function lookForProject(look: Look, lutIds: readonly string[]): { look: Look; lostLut: boolean } {
  if (!look.lut || lutIds.includes(look.lut)) return { look, lostLut: false };
  return { look: { ...look, lut: "", lutMix: 1000 }, lostLut: true };
}

/** "Still 3", one past the highest number already used. */
export function nextName(stills: readonly Still[]): string {
  let n = 0;
  for (const s of stills) {
    const m = /^Still (\d+)$/.exec(s.name);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `Still ${n + 1}`;
}

/** Newest first, keeping at most MAX_STILLS. */
export function withStill(stills: readonly Still[], still: Still): Still[] {
  return [still, ...stills.filter((s) => s.id !== still.id)].slice(0, MAX_STILLS);
}

function isStill(v: unknown): v is Still {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const look = o.look as Record<string, unknown> | undefined;
  return (
    typeof o.id === "string" &&
    typeof o.name === "string" &&
    typeof o.image === "string" &&
    o.image.startsWith("data:image/") &&
    typeof o.at === "number" &&
    !!look &&
    typeof look.grade === "object" &&
    look.grade !== null
  );
}

function load(): Still[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter(isStill).slice(0, MAX_STILLS);
  } catch {
    return [];
  }
}

interface GalleryState {
  stills: Still[];
  /** The still shown against the live picture, and where the wipe line sits (0..1 from the left). */
  wipe: { id: string; at: number } | null;
  add(still: Still): void;
  remove(id: string): void;
  rename(id: string, name: string): void;
  setWipe(wipe: { id: string; at: number } | null): void;
}

/** Saves the list; false when local storage is full. */
function save(stills: Still[]): boolean {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(stills));
    return true;
  } catch {
    return false;
  }
}

export const useGallery = create<GalleryState>((set, get) => ({
  stills: load(),
  wipe: null,
  add(still) {
    let stills = withStill(get().stills, still);
    // When storage is full, let the oldest stills go to make room.
    while (!save(stills) && stills.length > 1) stills = stills.slice(0, -1);
    set({ stills });
  },
  remove(id) {
    const stills = get().stills.filter((s) => s.id !== id);
    save(stills);
    set({ stills, wipe: get().wipe?.id === id ? null : get().wipe });
  },
  rename(id, name) {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    const stills = get().stills.map((s) => (s.id === id ? { ...s, name: clean } : s));
    save(stills);
    set({ stills });
  },
  setWipe(wipe) {
    set({ wipe: wipe ? { id: wipe.id, at: Math.min(1, Math.max(0, wipe.at)) } : null });
  },
}));
