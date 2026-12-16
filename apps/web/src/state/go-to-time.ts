import { create } from "zustand";

export const useGoToTime = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

/**
 * Where a typed time points, in seconds, or null when it can't be read.
 *
 * - `90`, `1.5`, `90s`: seconds. `2m`: minutes. `12f`: frames.
 * - `1:30` (m:s), `1:02:03` (h:m:s), `00:01:02:12` (h:m:s:frames, `;` too).
 * - A leading `+` or `-` moves from `current` instead.
 */
export function parseGoTo(text: string, fpsNum: number, fpsDen: number, current: number): number | null {
  const fps = fpsNum / fpsDen;
  const nominal = Math.round(fps);
  let s = text.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  let sign = 0;
  if (s[0] === "+" || s[0] === "-") {
    sign = s[0] === "+" ? 1 : -1;
    s = s.slice(1);
  }
  let secs: number | null = null;
  const unit = /^(\d+(?:\.\d+)?)(f|s|m)?$/.exec(s);
  if (unit) {
    const n = Number(unit[1]);
    secs = unit[2] === "f" ? Math.round(n) / fps : unit[2] === "m" ? n * 60 : n;
  } else if (/^\d+([:;]\d+(\.\d+)?){1,3}$/.test(s)) {
    const parts = s.split(/[:;]/).map(Number);
    if (parts.length === 4) {
      const [h, m, sec, f] = parts as [number, number, number, number];
      if (m >= 60 || sec >= 60 || f >= nominal || !Number.isInteger(f)) return null;
      secs = ((h * 3600 + m * 60 + sec) * nominal + f) / fps;
    } else {
      const [a, b, c] = parts;
      if (parts.length === 2) {
        if (b! >= 60) return null;
        secs = a! * 60 + b!;
      } else {
        if (b! >= 60 || c! >= 60) return null;
        secs = a! * 3600 + b! * 60 + c!;
      }
    }
  }
  if (secs === null || !Number.isFinite(secs)) return null;
  const at = sign === 0 ? secs : current + sign * secs;
  return Math.max(0, at);
}
