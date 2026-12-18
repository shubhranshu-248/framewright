import { create } from "zustand";
import { isDesktop } from "./env";

/**
 * Organisation policy: a policy.json that IT places next to the app (desktop)
 * or beside the web app's index.html. Settings it sets are locked and shown
 * as managed. Made with the Console's policy builder.
 */
export interface Policy {
  crashReports?: "off" | "user";
  usageCounts?: "off" | "user";
  updates?: "auto" | "notify" | "off";
  updateChannel?: "stable" | "beta" | "nightly";
  modelDownloads?: "allow" | "block";
  assetDownloads?: "allow" | "block";
  remoteConfig?: "allow" | "block";
}

const ALLOWED: { [K in keyof Policy]-?: readonly string[] } = {
  crashReports: ["off", "user"],
  usageCounts: ["off", "user"],
  updates: ["auto", "notify", "off"],
  updateChannel: ["stable", "beta", "nightly"],
  modelDownloads: ["allow", "block"],
  assetDownloads: ["allow", "block"],
  remoteConfig: ["allow", "block"],
};

/** Keeps only known keys with allowed values; anything else is ignored, never fatal. */
export function parsePolicy(raw: unknown): Policy {
  if (!raw || typeof raw !== "object") return {};
  const out: Policy = {};
  for (const [k, allowed] of Object.entries(ALLOWED)) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && allowed.includes(v)) (out as Record<string, string>)[k] = v;
  }
  return out;
}

export const usePolicy = create<{ policy: Policy; loaded: boolean }>(() => ({ policy: {}, loaded: false }));

async function readDesktopPolicy(): Promise<unknown> {
  const tauri = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string) => Promise<unknown> } }).__TAURI_INTERNALS__;
  const text = await tauri?.invoke("read_policy");
  return typeof text === "string" && text ? JSON.parse(text) : null;
}

async function readWebPolicy(): Promise<unknown> {
  const res = await fetch("./policy.json", { cache: "no-store" });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return null;
  return res.json();
}

/** Reads the policy once at start. A missing or broken file means no policy. */
export async function loadPolicy(): Promise<Policy> {
  let raw: unknown = null;
  try {
    raw = isDesktop() ? await readDesktopPolicy() : await readWebPolicy();
  } catch {
    raw = null;
  }
  const policy = parsePolicy(raw);
  usePolicy.setState({ policy, loaded: true });
  return policy;
}

export const policy = (): Policy => usePolicy.getState().policy;
