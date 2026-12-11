import { classify, type TierSignals } from "../../../web/src/perf/tier";

/**
 * "Will it run on my PC?": the same tier rules the editor uses at start-up
 * (ADR-007), plus a check that this browser can encode H.264 for export.
 * Runs only in the visitor's browser; nothing is sent anywhere.
 */
export interface CheckResult {
  signals: TierSignals;
  gpuName: string;
  h264Encode: boolean | null;
  tier: ReturnType<typeof classify>;
  os: "windows" | "mac" | "linux" | "android" | "ios" | "other";
}

export function detectOs(ua: string): CheckResult["os"] {
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "mac";
  if (/Linux|X11/i.test(ua)) return "linux";
  return "other";
}

type AdapterLike = { info?: { vendor: string; architecture: string; description?: string; device?: string }; isFallbackAdapter?: boolean };

export async function runCheck(): Promise<CheckResult> {
  const nav = navigator as unknown as {
    gpu?: { requestAdapter(): Promise<AdapterLike | null> };
    deviceMemory?: number;
    userAgentData?: { mobile: boolean };
    userAgent: string;
  };
  let adapter: TierSignals["adapter"] = null;
  let gpuName = "";
  if (nav.gpu) {
    try {
      const a = await nav.gpu.requestAdapter();
      if (a) {
        const info = a.info ?? { vendor: "", architecture: "" };
        adapter = { vendor: info.vendor, architecture: info.architecture, isFallback: a.isFallbackAdapter ?? false };
        gpuName = [info.vendor, info.architecture, info.description].filter(Boolean).join(" ");
      }
    } catch {
      adapter = null;
    }
  }
  const signals: TierSignals = {
    webgpu: !!nav.gpu && adapter !== null,
    webcodecs: typeof globalThis.VideoDecoder === "function",
    adapter,
    deviceMemoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    touchPrimary: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    mobile: nav.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/.test(nav.userAgent),
    screenMinPx: Math.min(screen.width, screen.height),
  };
  let h264Encode: boolean | null = null;
  if (typeof globalThis.VideoEncoder === "function") {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1920, height: 1080, bitrate: 12_000_000, framerate: 30 });
      h264Encode = !!r.supported;
    } catch {
      h264Encode = false;
    }
  }
  return { signals, gpuName, h264Encode, tier: classify(signals), os: detectOs(nav.userAgent) };
}

/** What each tier means for the visitor, in the words the download page uses. */
export const TIER_TEXT: Record<string, { verdict: string; detail: string; level: "ok" | "warn" | "bad" }> = {
  high: { verdict: "Yes. This PC is high tier.", detail: "4K at 60 fps plays at full resolution; proxies are optional.", level: "ok" },
  mid: { verdict: "Yes. This PC is mid tier.", detail: "1080p plays at full resolution; 4K and long recordings play through proxies, made for you in the background.", level: "ok" },
  low: { verdict: "Yes, with proxies. This PC is low tier.", detail: "Preview runs at 720p through proxies; export is still full quality, just slower.", level: "warn" },
  tablet: { verdict: "Partly. Tablets get the touch layout.", detail: "The web editor works with proxies; the Windows app needs a PC.", level: "warn" },
  phone: { verdict: "Not yet on phones.", detail: "Open this page on the PC you edit on.", level: "warn" },
  unsupported: { verdict: "Not in this browser.", detail: "Framewright needs WebGPU and WebCodecs. Update Chrome or Edge, or check that hardware acceleration is on.", level: "bad" },
};
