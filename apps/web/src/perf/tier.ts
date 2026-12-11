import type { Tier } from "@framewright/media-web/src/import";

/**
 * Device tier at start-up (ADR-007). Pure rules over a few browser signals,
 * so they can be tested without a GPU. The user can override the result
 * (Settings > Performance, stored under OVERRIDE_KEY); a first-run
 * benchmark refines it later.
 */
export type DetectedTier = Tier | "unsupported";

export interface TierSignals {
  webgpu: boolean;
  webcodecs: boolean;
  adapter: { vendor: string; architecture: string; isFallback: boolean } | null;
  /** navigator.deviceMemory (GB, capped at 8 by browsers), if exposed. */
  deviceMemoryGb: number | null;
  /** Primary pointer is coarse (touch). */
  touchPrimary: boolean;
  /** Mobile per UA client hints or UA string. */
  mobile: boolean;
  /** Shorter screen side in CSS pixels. */
  screenMinPx: number;
}

export interface TierResult {
  tier: DetectedTier;
  reason: string;
}

export const OVERRIDE_KEY = "fw.tier";

const DISCRETE_INTEL = /^(xe-hpg|alchemist|battlemage|celestial)/i;

export function classify(s: TierSignals): TierResult {
  if (!s.webgpu || !s.webcodecs) {
    return { tier: "unsupported", reason: `missing ${!s.webgpu ? "WebGPU" : "WebCodecs"}` };
  }
  if (s.touchPrimary && s.mobile) {
    return s.screenMinPx < 600
      ? { tier: "phone", reason: "touch, small screen" }
      : { tier: "tablet", reason: "touch, large screen" };
  }
  const a = s.adapter;
  if (!a) return { tier: "mid", reason: "no adapter details" };
  // SwiftShader (Chrome's software renderer, common in VMs and remote desktops)
  // does not always say it is a fallback adapter.
  if (a.isFallback || /swiftshader/i.test(a.architecture) || /swiftshader/i.test(a.vendor)) return { tier: "low", reason: "software GPU" };

  const vendor = a.vendor.toLowerCase();
  let tier: Tier;
  let reason: string;
  if (vendor === "nvidia" || vendor === "amd") {
    tier = "high";
    reason = `${vendor} GPU`;
  } else if (vendor === "intel") {
    tier = DISCRETE_INTEL.test(a.architecture) ? "high" : "mid";
    reason = `intel ${a.architecture || "GPU"}`;
  } else if (vendor === "apple") {
    tier = "mid";
    reason = "Apple GPU";
  } else {
    tier = "mid";
    reason = vendor ? `${vendor} GPU` : "unknown GPU";
  }

  // Little memory caps the tier: caches and proxies are sized from it.
  if (s.deviceMemoryGb !== null && s.deviceMemoryGb <= 4) {
    const lowered: Tier = tier === "high" ? "mid" : "low";
    return { tier: lowered, reason: `${reason}, ${s.deviceMemoryGb} GB memory` };
  }
  return { tier, reason };
}

const TIERS: readonly DetectedTier[] = ["high", "mid", "low", "tablet", "phone"];

/** Read the signals from this browser and classify, honouring an override. */
export async function detectTier(storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): Promise<TierResult> {
  const forced = storage?.getItem(OVERRIDE_KEY);
  if (forced && TIERS.includes(forced as DetectedTier)) return { tier: forced as Tier, reason: "chosen in settings" };

  type AdapterLike = { info?: { vendor: string; architecture: string }; isFallbackAdapter?: boolean };
  const nav = navigator as unknown as {
    gpu?: { requestAdapter(): Promise<AdapterLike | null> };
    deviceMemory?: number;
    userAgentData?: { mobile: boolean };
    userAgent: string;
  };
  let adapter: TierSignals["adapter"] = null;
  if (nav.gpu) {
    try {
      const a = await nav.gpu.requestAdapter();
      if (a) {
        const info = a.info ?? { vendor: "", architecture: "" };
        const fallback = a.isFallbackAdapter ?? (info as { isFallbackAdapter?: boolean }).isFallbackAdapter ?? false;
        adapter = { vendor: info.vendor, architecture: info.architecture, isFallback: fallback };
      }
    } catch {
      adapter = null;
    }
  }
  return classify({
    webgpu: !!nav.gpu && adapter !== null,
    webcodecs: typeof globalThis.VideoDecoder === "function",
    adapter,
    deviceMemoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    touchPrimary: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    mobile: nav.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/.test(nav.userAgent),
    screenMinPx: Math.min(screen.width, screen.height),
  });
}
