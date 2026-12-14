import { create } from "zustand";
import type { ProjectView, TitleStyle } from "@framewright/engine-wasm";

/** Which guides the program viewer draws. */
export type GuideKind = "safe" | "thirds" | "phone";

export const GUIDE_KINDS: readonly { kind: GuideKind; label: string; title: string }[] = [
  { kind: "safe", label: "Safe areas", title: "Action safe (93%) and title safe (90%), with the centre" },
  { kind: "thirds", label: "Thirds", title: "Rule-of-thirds grid for framing faces and horizons" },
  { kind: "phone", label: "Phone apps", title: "Where short-video apps put their buttons and captions over a vertical video" },
];

/**
 * Parts of a vertical (9:16) frame that short-video apps usually cover,
 * as fractions of the frame: the top bar, the caption and music line at
 * the bottom, the like and share buttons on the right and a thin left
 * margin. The apps differ a little; these hold for the common ones.
 */
export const PHONE_COVER = { top: 0.12, bottom: 0.22, right: 0.14, left: 0.06 } as const;

/** One guide mark, in fractions of the frame (0..1). */
export type GuideShape =
  | { type: "frame"; x: number; y: number; w: number; h: number; dashed?: boolean }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number }
  | { type: "cover"; x: number; y: number; w: number; h: number; label?: string }
  | { type: "cross"; x: number; y: number };

/** The marks for a kind of guide, in fractions of the frame. */
export function guideShapes(kind: GuideKind): GuideShape[] {
  if (kind === "thirds") {
    const t = [1 / 3, 2 / 3];
    return [
      ...t.map((x): GuideShape => ({ type: "line", x1: x, y1: 0, x2: x, y2: 1 })),
      ...t.map((y): GuideShape => ({ type: "line", x1: 0, y1: y, x2: 1, y2: y })),
    ];
  }
  if (kind === "phone") {
    const c = PHONE_COVER;
    const midH = 1 - c.top - c.bottom;
    return [
      { type: "cover", x: 0, y: 0, w: 1, h: c.top, label: "Top bar" },
      { type: "cover", x: 0, y: 1 - c.bottom, w: 1, h: c.bottom, label: "Caption and music" },
      { type: "cover", x: 1 - c.right, y: c.top, w: c.right, h: midH, label: "Buttons" },
      { type: "cover", x: 0, y: c.top, w: c.left, h: midH },
      { type: "frame", x: c.left, y: c.top, w: 1 - c.left - c.right, h: midH },
    ];
  }
  const inset = (f: number) => ({ x: (1 - f) / 2, y: (1 - f) / 2, w: f, h: f });
  return [
    { type: "frame", ...inset(0.93) },
    { type: "frame", ...inset(0.9), dashed: true },
    { type: "cross", x: 0.5, y: 0.5 },
  ];
}

/**
 * Whether a box (fractions of the frame) overlaps what phone apps cover.
 * Used to warn when a title or caption sits under the app's buttons.
 */
export function underPhoneUi(box: { x: number; y: number; w: number; h: number }): boolean {
  const c = PHONE_COVER;
  const eps = 1e-6;
  return box.y < c.top - eps || box.y + box.h > 1 - c.bottom + eps || box.x < c.left - eps || box.x + box.w > 1 - c.right + eps;
}

const KEY = "fw.guides";

function load(): { on: boolean; kind: GuideKind } {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "1") return { on: true, kind: "safe" };
    if (v && GUIDE_KINDS.some((g) => g.kind === v)) return { on: true, kind: v as GuideKind };
    const last = localStorage.getItem(`${KEY}.kind`);
    return { on: false, kind: GUIDE_KINDS.some((g) => g.kind === last) ? (last as GuideKind) : "safe" };
  } catch {
    return { on: false, kind: "safe" };
  }
}

function save(on: boolean, kind: GuideKind) {
  try {
    localStorage.setItem(KEY, on ? kind : "0");
    localStorage.setItem(`${KEY}.kind`, kind);
  } catch {
    // Private mode: the switch still works for this session.
  }
}

/** Guides over the program viewer; remembered on this device. */
export const useGuides = create<{ on: boolean; kind: GuideKind; toggle: () => void; setKind: (k: GuideKind) => void }>((set, get) => ({
  ...load(),
  toggle: () => {
    const on = !get().on;
    save(on, get().kind);
    set({ on });
  },
  setKind: (kind) => {
    save(true, kind);
    set({ kind, on: true });
  },
}));

/**
 * A title's text box, roughly, in fractions of a `w` x `h` frame: its
 * position is the box's centre and its size is in pixels of a 1080-line
 * frame; x is where the text starts, centre or ends, by its alignment.
 * Glyph widths are averaged, so this is a hint, not a measurement.
 */
export function titleBox(style: TitleStyle, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const lines = style.text.split("\n");
  const longest = Math.max(1, ...lines.map((l) => [...l].length));
  const linePx = (style.size * h) / 1080;
  const bh = (lines.length * linePx * 1.2) / h;
  const bw = Math.min(1, (longest * linePx * 0.55) / w);
  const ax = style.x / 1000;
  const cy = style.y / 1000;
  const align = style.align ?? "center";
  const left = align === "left" ? ax : align === "right" ? ax - bw : ax - bw / 2;
  return { x: left, y: cy - bh / 2, w: bw, h: bh };
}

/**
 * The style with the title moved (not resized) into the part of a vertical
 * frame phone apps leave clear, or null when it already is clear or cannot
 * fit there.
 */
export function clearOfPhoneUi(style: TitleStyle, w: number, h: number): TitleStyle | null {
  const b = titleBox(style, w, h);
  if (!underPhoneUi(b)) return null;
  const c = PHONE_COVER;
  // A little breathing room, which also keeps rounding to thousandths inside.
  const pad = 0.01;
  const fit = (lo0: number, hi0: number, size: number, centre: number) => {
    const lo = lo0 + pad;
    const hi = hi0 - pad;
    if (size > hi - lo) return null;
    return Math.min(hi - size / 2, Math.max(lo + size / 2, centre));
  };
  const cx = fit(c.left, 1 - c.right, b.w, b.x + b.w / 2);
  const cy = fit(c.top, 1 - c.bottom, b.h, style.y / 1000);
  if (cx === null || cy === null) return null;
  // Back from the box's centre to the anchor its alignment uses.
  const align = style.align ?? "center";
  const anchor = align === "left" ? cx - b.w / 2 : align === "right" ? cx + b.w / 2 : cx;
  const x = Math.round(anchor * 1000);
  const y = Math.round(cy * 1000);
  return x === style.x && y === style.y ? null : { ...style, x, y };
}

/** Title clips on the timeline that phone apps would cover, with the fix for each (null when it cannot fit). */
export function titlesUnderPhoneUi(view: ProjectView): { clip: string; fix: TitleStyle | null }[] {
  const out: { clip: string; fix: TitleStyle | null }[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      if (!c.title || !c.title.text.trim()) continue;
      if (!underPhoneUi(titleBox(c.title, view.width, view.height))) continue;
      out.push({ clip: c.id, fix: clearOfPhoneUi(c.title, view.width, view.height) });
    }
  }
  return out;
}
