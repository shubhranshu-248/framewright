import { create } from "zustand";
import { BUILD_CHANNEL, type Channel } from "./env";
import { policy } from "./policy";

/**
 * This person's platform choices. Both reporting switches start off and stay
 * off until they are switched on in Settings > Privacy. Stored on this
 * computer only.
 */
export interface Prefs {
  crashReports: boolean;
  usageCounts: boolean;
  updates: "auto" | "notify" | "off";
  channel: Channel;
}

const KEY = "fw.platform";
const DEFAULTS: Prefs = { crashReports: false, usageCounts: false, updates: "auto", channel: BUILD_CHANNEL };

function read(): Prefs {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "null");
    return { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  } catch {
    return DEFAULTS;
  }
}

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...read(),
  set: (p) => {
    set(p);
    const { set: _s, ...rest } = get();
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(rest));
    } catch {
      /* storage full or blocked: the choice lasts for this session */
    }
  },
}));

/** What actually applies: the person's choice unless the organisation's policy locks it. */
export function effective(): Prefs & { locked: Partial<Record<keyof Prefs, true>> } {
  const p = usePrefs.getState();
  const pol = policy();
  const locked: Partial<Record<keyof Prefs, true>> = {};
  const out: Prefs = { crashReports: p.crashReports, usageCounts: p.usageCounts, updates: p.updates, channel: p.channel };
  if (pol.crashReports === "off") ((out.crashReports = false), (locked.crashReports = true));
  if (pol.usageCounts === "off") ((out.usageCounts = false), (locked.usageCounts = true));
  if (pol.updates) ((out.updates = pol.updates), (locked.updates = true));
  if (pol.updateChannel) ((out.channel = pol.updateChannel), (locked.channel = true));
  return { ...out, locked };
}

/**
 * A number from 0 to 99 picked once on this computer and never sent. Staged
 * rollouts compare it with a share, so the server never learns who got what.
 */
export function bucket(): number {
  const k = "fw.bucket";
  try {
    const v = Number(globalThis.localStorage?.getItem(k));
    if (Number.isInteger(v) && v >= 0 && v < 100 && globalThis.localStorage?.getItem(k) !== null) return v;
    const n = Math.floor(Math.random() * 100);
    globalThis.localStorage?.setItem(k, String(n));
    return n;
  } catch {
    return 0;
  }
}
