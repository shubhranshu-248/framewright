import { create } from "zustand";

/**
 * Light or dark. "system" follows the computer's setting and changes with
 * it. Stored on this computer; index.html applies it before the first paint
 * so there is no flash of the other theme.
 */
export type Theme = "dark" | "light" | "system";

const KEY = "fw.theme";
const BG = { dark: "#16181b", light: "#f3f4f6" } as const;

export function readTheme(): Theme {
  try {
    const t = globalThis.localStorage?.getItem(KEY);
    return t === "light" || t === "system" ? t : "dark";
  } catch {
    return "dark";
  }
}

const systemLight = () => globalThis.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;

/** The theme actually drawn for a choice. */
export function resolveTheme(theme: Theme, prefersLight = systemLight()): "dark" | "light" {
  return theme === "system" ? (prefersLight ? "light" : "dark") : theme;
}

export function applyTheme(theme: Theme, doc: Document = document): void {
  const t = resolveTheme(theme);
  doc.documentElement.dataset.theme = t;
  doc.querySelector('meta[name="theme-color"]')?.setAttribute("content", BG[t]);
}

export const useTheme = create<{ theme: Theme; set: (t: Theme) => void }>((set) => ({
  theme: readTheme(),
  set: (theme) => {
    try {
      globalThis.localStorage?.setItem(KEY, theme);
    } catch {
      /* the choice lasts for this session */
    }
    applyTheme(theme);
    set({ theme });
  },
}));

/** Applies the stored theme and follows the system while "system" is chosen. */
export function installTheme(): () => void {
  applyTheme(useTheme.getState().theme);
  const mq = globalThis.matchMedia?.("(prefers-color-scheme: light)");
  const onChange = () => {
    if (useTheme.getState().theme === "system") applyTheme("system");
  };
  mq?.addEventListener?.("change", onChange);
  return () => mq?.removeEventListener?.("change", onChange);
}
