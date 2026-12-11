/**
 * Decides on import whether a file gets a lighter proxy for editing
 * (master plan, "Proxies by default where needed"). Export always reads
 * the original; the proxy only makes preview and scrubbing fast.
 */

import type { ProbeResult } from "./probe";

export type Tier = "high" | "mid" | "low" | "tablet" | "phone";

export type ProxyReason =
  | "cannot-decode"
  | "above-tier-resolution"
  | "high-frame-rate"
  | "variable-frame-rate"
  | "hdr-on-small-tier";

export interface ProxyDecision {
  proxy: boolean;
  reasons: ProxyReason[];
  /** Proxy height in pixels (width follows the aspect ratio). */
  height: number;
}

/** Largest picture each tier plays from originals in real time (ADR-007). */
const MAX_LIVE_PIXELS: Record<Tier, number> = {
  high: 3840 * 2160,
  mid: 1920 * 1080,
  low: 1280 * 720,
  tablet: 1920 * 1080,
  phone: 1280 * 720,
};

const PROXY_HEIGHT: Record<Tier, number> = {
  high: 1080,
  mid: 1080,
  low: 720,
  tablet: 720,
  phone: 540,
};

export function decideProxy(probe: ProbeResult, tier: Tier): ProxyDecision {
  const reasons: ProxyReason[] = [];
  const v = probe.video;
  if (v) {
    if (!v.canDecode) reasons.push("cannot-decode");
    if (v.width * v.height > MAX_LIVE_PIXELS[tier]) reasons.push("above-tier-resolution");
    if (v.fps > 60.5 && tier !== "high") reasons.push("high-frame-rate");
    // Phone and screen recordings often drift in frame rate; a constant-rate
    // proxy keeps the timeline frame-accurate (P-3).
    if (!v.constantFrameRate) reasons.push("variable-frame-rate");
    if (v.hdr && (tier === "low" || tier === "phone")) reasons.push("hdr-on-small-tier");
  }
  const height = v ? Math.min(PROXY_HEIGHT[tier], v.height) : 0;
  return { proxy: reasons.length > 0, reasons, height };
}
