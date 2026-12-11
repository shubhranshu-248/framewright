import { describe, expect, it } from "vitest";
import { classify, detectTier, type TierSignals } from "./tier";

const base: TierSignals = {
  webgpu: true,
  webcodecs: true,
  adapter: { vendor: "nvidia", architecture: "lovelace", isFallback: false },
  deviceMemoryGb: 8,
  touchPrimary: false,
  mobile: false,
  screenMinPx: 1080,
};
const tier = (s: Partial<TierSignals>) => classify({ ...base, ...s }).tier;

describe("device tier (ADR-007)", () => {
  it("matches the owner's two reference GPUs", () => {
    expect(tier({})).toBe("high");
    expect(tier({ adapter: { vendor: "intel", architecture: "gen-12lp", isFallback: false } })).toBe("mid");
  });
  it("treats Intel Arc as discrete and Apple GPUs as mid", () => {
    expect(tier({ adapter: { vendor: "intel", architecture: "xe-hpg", isFallback: false } })).toBe("high");
    expect(tier({ adapter: { vendor: "apple", architecture: "metal-3", isFallback: false } })).toBe("mid");
  });
  it("drops a tier on 4 GB devices and uses low for software GPUs", () => {
    expect(tier({ deviceMemoryGb: 4 })).toBe("mid");
    expect(tier({ deviceMemoryGb: 2, adapter: { vendor: "intel", architecture: "gen-9", isFallback: false } })).toBe("low");
    expect(tier({ adapter: { vendor: "google", architecture: "swiftshader", isFallback: true } })).toBe("low");
    expect(tier({ adapter: { vendor: "google", architecture: "swiftshader", isFallback: false } })).toBe("low");
  });
  it("puts touch devices on tablet or phone by screen size", () => {
    expect(tier({ touchPrimary: true, mobile: true, screenMinPx: 390 })).toBe("phone");
    expect(tier({ touchPrimary: true, mobile: true, screenMinPx: 820 })).toBe("tablet");
  });
  it("is honest when WebGPU or WebCodecs is missing", () => {
    expect(classify({ ...base, webgpu: false })).toEqual({ tier: "unsupported", reason: "missing WebGPU" });
    expect(tier({ webcodecs: false })).toBe("unsupported");
  });
  it("uses a valid override from settings", async () => {
    expect(await detectTier({ getItem: () => "low" })).toEqual({ tier: "low", reason: "chosen in settings" });
  });
});
