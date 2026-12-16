import { create } from "zustand";

/**
 * Colours picked lately, offered as swatches in every colour picker (with
 * the brand kit's colours first), so a title and its outline match the
 * shape behind them without retyping a hex code. Kept on this device.
 */
export const MAX_RECENT = 12;
export const COLOUR_LIST_ID = "fw-colours";
const KEY = "fw.recentColours";
const HEX = /^#[0-9a-f]{6}$/;

function load(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && HEX.test(x)).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** `list` with `hex` moved to the front, at most MAX_RECENT long. */
export function withRecent(list: readonly string[], hex: string): string[] {
  const h = hex.toLowerCase();
  if (!HEX.test(h)) return [...list];
  return [h, ...list.filter((x) => x !== h)].slice(0, MAX_RECENT);
}

export const useRecentColours = create<{ colours: string[]; remember: (hex: string) => void }>((set, get) => ({
  colours: typeof localStorage === "undefined" ? [] : load(),
  remember: (hex) => {
    const colours = withRecent(get().colours, hex);
    if (colours.join() === get().colours.join()) return;
    set({ colours });
    try {
      localStorage.setItem(KEY, JSON.stringify(colours));
    } catch {
      // Storage full or blocked: the swatches just won't last.
    }
  },
}));

/** Swatches for the pickers: brand colours, then recent ones, without repeats. */
export function swatches(brand: readonly string[], recent: readonly string[]): string[] {
  const out: string[] = [];
  for (const c of [...brand, ...recent]) {
    const h = c.toLowerCase();
    if (HEX.test(h) && !out.includes(h)) out.push(h);
  }
  return out;
}

/** Remember every colour picked in any colour input on the page. */
export function installColourMemory(target: Document = document): () => void {
  const onChange = (e: Event) => {
    const el = e.target as HTMLInputElement | null;
    if (el?.tagName === "INPUT" && el.type === "color") useRecentColours.getState().remember(el.value);
  };
  target.addEventListener("change", onChange, true);
  return () => target.removeEventListener("change", onChange, true);
}
