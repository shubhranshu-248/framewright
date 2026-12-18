import { create } from "zustand";
import { APP_VERSION, CONSOLE_URL, isDesktop } from "./env";
import { bucket, effective } from "./prefs";
import { versionIn } from "./remote-config";

/**
 * Update check against the Console's release feed for this install's
 * channel. A release is offered only when it is newer than this build and
 * this computer's private bucket falls inside its rollout share. The desktop
 * app installs through the signed Tauri updater; the web app only needs a
 * reload, because the newest build is what the server hands out.
 */
export interface UpdateInfo {
  version: string;
  notes: string;
  channel: string;
}

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "none"; at: number }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "off"; reason: string }
  | { kind: "error"; at: number };

export const useUpdates = create<{ state: UpdateState }>(() => ({ state: { kind: "idle" } }));

const newer = (a: string, b: string) => !versionIn(b, a);

/** Reads a feed body: what to offer, or null. Pure, for tests. */
export function pickUpdate(feed: unknown, current: string, myBucket: number): UpdateInfo | null {
  if (!feed || typeof feed !== "object") return null;
  const f = feed as { version?: unknown; notes?: unknown; framewright?: { channel?: unknown; rollout?: unknown } };
  if (typeof f.version !== "string" || !newer(f.version, current)) return null;
  const rollout = typeof f.framewright?.rollout === "number" ? f.framewright.rollout : 100;
  if (myBucket >= rollout) return null;
  return { version: f.version, notes: typeof f.notes === "string" ? f.notes : "", channel: String(f.framewright?.channel ?? "") };
}

const LAST = "fw.updateCheck";
const DAY = 86_400_000;

/** Checks now (manual) or at most once a day (automatic). Never throws. */
export async function checkForUpdate(manual = false, fetchImpl: typeof fetch = fetch, url = CONSOLE_URL, now = Date.now()): Promise<UpdateState> {
  const set = (state: UpdateState) => (useUpdates.setState({ state }), state);
  const prefs = effective();
  if (!url) return set({ kind: "off", reason: "This build has no update server set." });
  if (prefs.updates === "off" && prefs.locked.updates) return set({ kind: "off", reason: "Your organisation has turned update checks off." });
  // Only "auto" checks by itself; the others wait for Check now.
  if (!manual && prefs.updates !== "auto") return set({ kind: "off", reason: prefs.updates === "off" ? "Update checks are off." : "Updates are checked when you press Check now." });
  if (!manual) {
    const last = Number(globalThis.localStorage?.getItem(LAST) ?? 0);
    if (now - last < DAY) return useUpdates.getState().state;
  }
  set({ kind: "checking" });
  try {
    const res = await fetchImpl(`${url}/feed/${prefs.channel}.json`, { mode: "cors", credentials: "omit", cache: "no-store" });
    globalThis.localStorage?.setItem(LAST, String(now));
    // 204: the Console has nothing live on this channel.
    if (res.status === 204 || res.status === 404) return set({ kind: "none", at: now });
    if (!res.ok) return set({ kind: "error", at: now });
    const info = pickUpdate(await res.json(), APP_VERSION, bucket());
    return set(info ? { kind: "available", info } : { kind: "none", at: now });
  } catch {
    return set({ kind: "error", at: now });
  }
}

/** Installs the offered update: the desktop updater, or a reload on the web. */
export async function installUpdate(): Promise<void> {
  if (isDesktop()) {
    const tauri = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
    await tauri?.invoke("install_update", { channel: effective().channel });
    return;
  }
  location.reload();
}
