import { create } from "zustand";

/**
 * Keys from other editors: a key layout maps the keys someone already knows
 * (Premiere Pro's Ctrl+K to split, Final Cut's Cmd+T for a transition) onto
 * Framewright's own, and anyone can add keys of their own the same way. A
 * mapped key press is replayed as the key it stands for, so every shortcut
 * keeps one implementation. Framewright's own keys keep working.
 */

/** A key with its modifiers, as written in the help: "Ctrl+Shift+K", "C", "Space". */
export type Combo = string;

export interface KeyLayout {
  id: string;
  label: string;
  /** Pressed key -> the Framewright key it acts as. */
  keys: Record<Combo, Combo>;
}

export const LAYOUTS: KeyLayout[] = [
  { id: "framewright", label: "Framewright", keys: {} },
  {
    id: "premiere",
    label: "Premiere Pro",
    keys: {
      "Ctrl+K": "S",
      "Ctrl+D": "D",
      "Ctrl+Shift+D": "D",
      "Alt+Delete": "Shift+Delete",
      "Ctrl+G": "Alt+G",
      "Ctrl+Shift+G": "Shift+Alt+G",
      "Shift+R": "Shift+F",
    },
  },
  {
    id: "finalcut",
    label: "Final Cut Pro",
    keys: {
      "Ctrl+T": "D",
      "Shift+F": "F",
      "Alt+F": "Shift+F",
      "Ctrl+Shift+G": "Shift+Alt+G",
      "Ctrl+=": "+",
      "Ctrl+-": "-",
      "Shift+Z": "\\",
      "Ctrl+L": "Ctrl+/",
      "Ctrl+Shift+F": "Ctrl+F",
    },
  },
  {
    id: "resolve",
    label: "DaVinci Resolve",
    keys: {
      "Ctrl+\\": "S",
      "Ctrl+T": "D",
      "Shift+Z": "\\",
      "Shift+N": "N",
      "Ctrl+Shift+V": "Ctrl+Alt+V",
    },
  },
];

const KEY_NAMES: Record<string, string> = { " ": "Space", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc" };

/** The combo a key press makes. Cmd counts as Ctrl, as everywhere else in the app. */
export function comboOf(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code">): Combo | null {
  if (["Control", "Meta", "Alt", "Shift", "AltGraph", "CapsLock"].includes(e.key)) return null;
  // With Alt, some layouts turn letters into symbols: read the physical key.
  const base = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const name = KEY_NAMES[base] ?? base;
  const mods = [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.shiftKey && name.length > 1 ? "Shift" : e.shiftKey && /^[A-Z0-9]$/.test(name) ? "Shift" : "", e.altKey ? "Alt" : ""].filter(Boolean);
  return [...mods, name].join("+");
}

/** A key event that presses `combo`. */
export function eventFor(combo: Combo): KeyboardEventInit {
  const parts = combo.split("+");
  // "+" itself is a key: "Ctrl++" ends with an empty part.
  const name = combo.endsWith("++") || combo === "+" ? "+" : parts[parts.length - 1]!;
  const mods = new Set(combo === "+" ? [] : parts.slice(0, -1));
  const back = Object.entries(KEY_NAMES).find(([, v]) => v === name)?.[0];
  const key = back ?? (name.length === 1 ? (mods.has("Shift") ? name.toUpperCase() : name.toLowerCase()) : name);
  const code = name === "Space" ? "Space" : /^[A-Z]$/.test(name) ? `Key${name}` : /^[0-9]$/.test(name) ? `Digit${name}` : back ?? name;
  return { key, code, ctrlKey: mods.has("Ctrl"), shiftKey: mods.has("Shift"), altKey: mods.has("Alt"), bubbles: true, cancelable: true };
}

const STORE = "fw.keys";

interface Saved {
  layout: string;
  own: Record<Combo, Combo>;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "") as Partial<Saved>;
    return { layout: typeof s.layout === "string" ? s.layout : "framewright", own: s.own && typeof s.own === "object" ? s.own : {} };
  } catch {
    return { layout: "framewright", own: {} };
  }
}

export const useKeymap = create<Saved & { setLayout: (id: string) => void; addOwn: (from: Combo, to: Combo) => void; removeOwn: (from: Combo) => void }>((set, get) => {
  const save = () => localStorage.setItem(STORE, JSON.stringify({ layout: get().layout, own: get().own }));
  return {
    ...load(),
    setLayout: (layout) => {
      set({ layout });
      save();
    },
    addOwn: (from, to) => {
      set({ own: { ...get().own, [from]: to } });
      save();
    },
    removeOwn: (from) => {
      const own = { ...get().own };
      delete own[from];
      set({ own });
      save();
    },
  };
});

/** What a pressed combo acts as, or null when it is not mapped. Your own keys win over the layout's. */
export function mapped(combo: Combo, s: Pick<Saved, "layout" | "own"> = useKeymap.getState()): Combo | null {
  const to = s.own[combo] ?? LAYOUTS.find((l) => l.id === s.layout)?.keys[combo];
  return to && to !== combo ? to : null;
}

const replayed = new WeakSet<Event>();

/** Press `combo` as Framewright's own key (no key layout remaps it), for the command palette. */
export function pressKey(combo: Combo, target: EventTarget = document.body): void {
  const e = new KeyboardEvent("keydown", eventFor(combo));
  replayed.add(e);
  target.dispatchEvent(e);
}

/** Replay mapped key presses as the keys they stand for, before any other handler sees them. */
export function installKeymap(target: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (replayed.has(e)) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
    if (el?.closest?.("[data-keycapture]")) return;
    const combo = comboOf(e);
    const to = combo && mapped(combo);
    if (!to) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const next = new KeyboardEvent("keydown", eventFor(to));
    replayed.add(next);
    (el ?? target.document.body).dispatchEvent(next);
  };
  target.addEventListener("keydown", onKey, true);
  return () => target.removeEventListener("keydown", onKey, true);
}
