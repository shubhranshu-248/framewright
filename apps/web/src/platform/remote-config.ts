import { create } from "zustand";
import { CONFIG_PUBLIC_KEY, CONSOLE_URL, APP_VERSION } from "./env";
import { policy } from "./policy";
import { bucket, effective } from "./prefs";

/**
 * Remote config: feature kill switches and short in-app messages from the
 * Console, fetched at most once a day. A feed is used only if its Ed25519
 * signature checks against the key built into the app; otherwise, offline,
 * or with no Console configured, every feature stays on.
 */
export interface RemoteMessage {
  id: number;
  text: string;
  level: "info" | "warning";
  link?: string;
  minVersion?: string;
  maxVersion?: string;
}

export interface RemoteConfig {
  flags: Record<string, { on: boolean; percent: number }>;
  messages: RemoteMessage[];
}

const CACHE = "fw.remoteConfig";
const DAY = 86_400_000;

export const useRemoteConfig = create<{ config: RemoteConfig | null }>(() => ({ config: readCache()?.config ?? null }));

function readCache(): { at: number; channel: string; config: RemoteConfig } | null {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(CACHE) ?? "null");
  } catch {
    return null;
  }
}

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function verify(body: string, signature: string, publicKey: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", unb64(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, unb64(signature), new TextEncoder().encode(body));
  } catch {
    return false;
  }
}

function semver(v: string): number[] {
  return v.split(/[.-]/).slice(0, 3).map((x) => Number(x) || 0);
}
export function versionIn(v: string, min?: string, max?: string): boolean {
  const cmp = (a: number[], b: number[]) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
  if (min && cmp(semver(v), semver(min)) < 0) return false;
  if (max && cmp(semver(v), semver(max)) > 0) return false;
  return true;
}

/** Fetch and check the feed if a day has passed. Never throws. */
export async function refreshRemoteConfig(now = Date.now(), fetchImpl: typeof fetch = fetch, opts = { url: CONSOLE_URL, key: CONFIG_PUBLIC_KEY }): Promise<RemoteConfig | null> {
  if (!opts.url || !opts.key || policy().remoteConfig === "block") return null;
  const channel = effective().channel;
  const cached = readCache();
  if (cached && cached.channel === channel && now - cached.at < DAY) return cached.config;
  try {
    const res = await fetchImpl(`${opts.url}/config/${channel}.json`, { mode: "cors", credentials: "omit", cache: "no-store" });
    if (!res.ok) return cached?.config ?? null;
    const text = await res.text();
    const sig = res.headers.get("X-Framewright-Signature");
    if (!sig || !(await verify(text, sig, opts.key))) return cached?.config ?? null;
    const raw = JSON.parse(text) as { flags?: RemoteConfig["flags"]; messages?: RemoteMessage[] };
    const config: RemoteConfig = { flags: raw.flags ?? {}, messages: raw.messages ?? [] };
    globalThis.localStorage?.setItem(CACHE, JSON.stringify({ at: now, channel, config }));
    useRemoteConfig.setState({ config });
    return config;
  } catch {
    return cached?.config ?? null;
  }
}

/** Is a feature on? Unknown flags and missing config mean yes. */
export function featureOn(key: string, config: RemoteConfig | null = useRemoteConfig.getState().config): boolean {
  const f = config?.flags[key];
  if (!f) return true;
  return f.on && bucket() < f.percent;
}

const SEEN = "fw.seenMessages";
export function unseenMessages(config: RemoteConfig | null = useRemoteConfig.getState().config, version = APP_VERSION): RemoteMessage[] {
  let seen: number[] = [];
  try {
    seen = JSON.parse(globalThis.localStorage?.getItem(SEEN) ?? "[]");
  } catch {
    seen = [];
  }
  return (config?.messages ?? []).filter((m) => !seen.includes(m.id) && versionIn(version, m.minVersion, m.maxVersion));
}

export function markSeen(id: number): void {
  try {
    const seen: number[] = JSON.parse(globalThis.localStorage?.getItem(SEEN) ?? "[]");
    globalThis.localStorage?.setItem(SEEN, JSON.stringify([...seen, id].slice(-100)));
  } catch {
    /* ignore */
  }
  // A new object, so components reading the config draw again without the message.
  const config = useRemoteConfig.getState().config;
  useRemoteConfig.setState({ config: config ? { ...config } : null });
}
