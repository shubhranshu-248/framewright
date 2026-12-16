import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { blurred, smearOf, split, transitionMove, BLUR_PEAK } from "./resolve";

const VIEW = { fpsNum: 30, fpsDen: 1 } as Pick<ProjectView, "fpsNum" | "fpsDen">;

describe("whip pan", () => {
  it("holds still at the ends and rushes through the middle", () => {
    const early = transitionMove("whip-left", 0.1)!;
    const push = transitionMove("push-left", 0.1)!;
    // Slower to leave than a push...
    expect(Math.abs(early.outgoing!.x)).toBeLessThan(Math.abs(push.outgoing!.x));
    // ...but meets it halfway.
    expect(transitionMove("whip-left", 0.5)!.incoming.x).toBe(500);
    expect(early.smear).toBe(true);
    expect(push.smear).toBeUndefined();
  });

  it("smears both pictures along the move", () => {
    const m = smearOf(undefined, "whip-left", 0.5, 1, VIEW, "incoming")!;
    expect(m.from.x).toBeGreaterThan(m.now.x);
    expect(m.to.x).toBeLessThan(m.now.x);
    expect(m.from.y).toBe(0);
    const out = smearOf(undefined, "whip-up", 0.5, 1, VIEW, "outgoing")!;
    expect(out.to.y).toBeGreaterThan(out.from.y);
  });

  it("has no smear when the picture does not move", () => {
    expect(smearOf(undefined, "whip-left", 1, 1, VIEW, "incoming")).toBeUndefined();
  });
});

describe("spin", () => {
  it("turns the new picture in a full circle while it grows", () => {
    const start = transitionMove("spin", 0)!;
    expect(start.incoming.rotation).toBe(-3600);
    expect(start.incoming.scale).toBeCloseTo(0.3);
    const end = transitionMove("spin", 1)!;
    expect(end.incoming.rotation === 0).toBe(true);
    expect(end.incoming.scale).toBe(1);
  });
});

describe("blur dissolve", () => {
  it("is sharp at the ends and blurriest halfway", () => {
    expect(blurred(undefined, 0).blur).toBe(0);
    expect(blurred(undefined, 0.5).blur).toBe(BLUR_PEAK);
    expect(blurred(undefined, 1).blur).toBe(0);
    expect(transitionMove("blur", 0.5)).toBeNull();
  });

  it("keeps a clip's own stronger blur and other effects", () => {
    const fx = blurred({ blur: 1000, sharpen: 0, vignette: 300, glow: 0, grain: 0 }, 0.1);
    expect(fx.blur).toBe(1000);
    expect(fx.vignette).toBe(300);
  });
});

describe("in the layer stack", async () => {
  const { videoLayersAt } = await import("./resolve");
  const S = 705_600_000;
  const base = { opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 };
  const withKind = (kind: string) =>
    ({
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
      media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: false }],
      tracks: [{ id: "t", kind: "video", name: "V1", clips: [
        { id: "a", media: "m", start: 0, sourceIn: 0, duration: 4 * S, ...base, dissolve: 0 },
        { id: "b", media: "m", start: 4 * S, sourceIn: 0, duration: 4 * S, ...base, dissolve: 2 * S, dissolveKind: kind },
      ] }],
    }) as unknown as ProjectView;

  it("gives both pictures of a whip motion blur", () => {
    const [a, b] = videoLayersAt(withKind("whip-right"), 5);
    expect(a!.motion).toBeDefined();
    expect(b!.motion).toBeDefined();
    expect(videoLayersAt(withKind("whip-right"), 6)[0]!.motion).toBeUndefined();
  });

  it("blurs both pictures of a blur dissolve, and fades the new one in", () => {
    const [a, b] = videoLayersAt(withKind("blur"), 5);
    expect(a!.effects!.blur).toBe(BLUR_PEAK);
    expect(b!.effects!.blur).toBe(BLUR_PEAK);
    expect(b!.opacity).toBeCloseTo(0.5);
    expect(videoLayersAt(withKind("blur"), 6.5)[0]!.effects).toBeUndefined();
  });

  it("turns a spinning picture", () => {
    const [, b] = videoLayersAt(withKind("spin"), 4.5);
    expect(b!.transform!.rotation).toBeLessThan(0);
    expect(b!.motion!.from.rotation).toBeLessThan(b!.motion!.to.rotation);
  });
});

describe("zoom out and glitch", () => {
  it("lands a zoom-out from three times the size, smeared", () => {
    const start = transitionMove("zoom-out", 0)!;
    expect(start.incoming.scale).toBe(3);
    expect(start.smear).toBe(true);
    expect(transitionMove("zoom-out", 1)!.incoming.scale).toBe(1);
    expect(transitionMove("zoom", 0.5)!.smear).toBe(true);
  });

  it("jumps between the pictures with split colours, strongest in the middle", () => {
    const shown = Array.from({ length: 40 }, (_, i) => transitionMove("glitch", i / 40)!.opacity);
    // Old picture first, new one at the end, flickering between in the middle.
    expect(shown.slice(0, 8).every((o) => o === 0)).toBe(true);
    expect(shown.slice(28).every((o) => o === 1)).toBe(true);
    const flips = shown.slice(8, 28).filter((o, i, a) => i > 0 && o !== a[i - 1]).length;
    expect(flips).toBeGreaterThan(1);
    expect(transitionMove("glitch", 0.5)!.split).toBe(1000);
    expect(transitionMove("glitch", 0)!.split).toBe(0);
    expect(split(undefined, 400).rgbSplit).toBe(400);
    expect(split({ blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 0, rgbSplit: 900 }, 400).rgbSplit).toBe(900);
  });
});

describe("circle reveal", () => {
  it("opens a round hole from nothing until it covers the corners", async () => {
    const { irisMask } = await import("./resolve");
    const mid = irisMask(0.5, 1920, 1080);
    // Round on a 16:9 frame: the height fraction is 16/9 times the width fraction.
    expect(mid.height / mid.width).toBeCloseTo(1920 / 1080, 1);
    const full = irisMask(1, 1920, 1080);
    const rx = (full.width / 1000) * 960;
    const ry = (full.height / 1000) * 540;
    expect(Math.hypot(960 / rx, 540 / ry)).toBeLessThan(1);
    expect(irisMask(0, 1920, 1080).width).toBe(1);
    expect(transitionMove("iris", 0.5)!.iris).toBeCloseTo(0.5);
  });
});

describe("flash", () => {
  it("cuts in the middle under a burst of white", async () => {
    const { flashAt, videoLayersAt } = await import("./resolve");
    expect(flashAt(0.5)).toBe(1);
    expect(flashAt(0)).toBe(0);
    expect(flashAt(1)).toBe(0);
    expect(flashAt(0.6)).toBeGreaterThan(flashAt(0.4));
    expect(transitionMove("flash", 0.4)!.opacity).toBe(0);
    expect(transitionMove("flash", 0.6)!.opacity).toBe(1);
    const S = 705_600_000;
    const base = { opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 };
    const view = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
      media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: false }],
      tracks: [{ id: "t", kind: "video", name: "V1", clips: [
        { id: "a", media: "m", start: 0, sourceIn: 0, duration: 4 * S, ...base, dissolve: 0 },
        { id: "b", media: "m", start: 4 * S, sourceIn: 0, duration: 4 * S, ...base, dissolve: S, dissolveKind: "flash" },
      ] }],
    } as unknown as ProjectView;
    const at = videoLayersAt(view, 4.5);
    expect(at.at(-1)!.solid).toBe("#ffffff");
    expect(at.at(-1)!.opacity).toBeCloseTo(1);
    expect(videoLayersAt(view, 5.5).map((h) => h.clipId)).toEqual(["b"]);
  });
});
