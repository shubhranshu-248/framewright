import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { audioClipsFrom, automateClipPan, clipOut, panOfKeys } from "../../player/audio";
import { fixedLevel, levelKeysOf } from "../../player/keyframes";

const clip = (extra: Partial<ClipView>): ClipView => ({
  id: "1", media: "a", start: 2 * S, sourceIn: S, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra,
});

describe("pan keyframes", () => {
  it("reads pan keys and the fixed pan as a level", () => {
    const c = clip({ pan: 30, panKeys: [{ at: S, value: -100 }] });
    expect(levelKeysOf(c, "pan").map((k) => k.value)).toEqual([-100]);
    expect(fixedLevel(c, "pan")).toBe(30);
    expect(fixedLevel(clip({}), "pan")).toBe(0);
  });
  it("maps keys to timeline seconds and -1..1", () => {
    const view: ProjectView = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [{ id: "a", name: "a", fingerprint: "c", duration: 9 * S, hasVideo: false, hasAudio: true }],
      tracks: [{ id: "t1", kind: "audio", name: "A1", clips: [clip({ panKeys: [{ at: S, value: -100 }, { at: 3 * S, value: 50, ease: "in-out" }] })] }],
    };
    const [a] = audioClipsFrom(view, 0);
    expect(a!.panKeys).toEqual([{ t: 2, v: -1 }, { t: 4, v: 0.5, ease: "in-out" }]);
  });
  it("eases between keys and holds outside them", () => {
    const keys = [{ t: 1, v: -1 }, { t: 3, v: 1 }];
    expect(panOfKeys(keys, 0)).toBe(-1);
    expect(panOfKeys(keys, 2)).toBeCloseTo(0);
    expect(panOfKeys(keys, 9)).toBe(1);
    expect(panOfKeys([{ t: 1, v: -1, ease: "hold" }, { t: 3, v: 1 }], 2)).toBe(-1);
  });
  it("writes the sweep onto the panner and builds one for keys alone", () => {
    const calls: [string, number, number][] = [];
    const param = {
      value: 0,
      setValueAtTime: (v: number, t: number) => calls.push(["set", v, t]),
      linearRampToValueAtTime: (v: number, t: number) => calls.push(["ramp", v, t]),
    } as unknown as AudioParam;
    automateClipPan(param, { panKeys: [{ t: 2, v: -1 }, { t: 3, v: 1 }], startSecs: 2, durationSecs: 2 }, (t) => t + 10, 0);
    expect(calls[0]).toEqual(["set", -1, 12]);
    expect(calls.at(-1)).toEqual(["ramp", 1, 14]);
    expect(calls.length).toBeGreaterThan(40);
    const made: string[] = [];
    const node = (name: string) => ({ name, pan: param, connect: () => made.push(name) });
    const ctx = { createStereoPanner: () => node("panner") } as unknown as BaseAudioContext;
    const out = clipOut(ctx, node("gain") as unknown as AudioNode, { panKeys: [{ t: 0, v: 1 }], startSecs: 0, durationSecs: 1 }, node("bus") as unknown as AudioNode, { ctxAt: (t) => t, from: 0 });
    expect(out).toHaveLength(1);
  });
});
