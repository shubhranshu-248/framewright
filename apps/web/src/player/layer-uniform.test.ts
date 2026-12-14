import { describe, expect, it } from "vitest";
import { effectsUniform, gradeUniform, grainUniform, keyUniform, LAYER_BYTES, layerUniform, lumaKeyUniform, motionUniform, maskUniform, transformUniform, wheelUniform } from "./compositor";

describe("layerUniform", () => {
  it("lays every part out where the old separate writes put it", () => {
    const layer = {
      opacity: 0.5,
      blend: "screen" as const,
      adjust: false,
      grade: { exposure: 100, contrast: 1100, saturation: 900, temperature: 10, tint: -20, lift: 5, gamma: 1000, gain: 1000 } as never,
      transform: { x: 10, y: -20, scale: 1200, rotation: 15, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } as never,
      effects: { blur: 100, sharpen: 0, vignette: 200, glow: 0, grain: 300 } as never,
      mask: { x: 500, y: 500, width: 400, height: 300, shape: "ellipse", feather: 50, invert: false } as never,
      time: 1.5,
    };
    const buf = layerUniform(layer, 0.75, 33);
    expect(buf.byteLength).toBe(LAYER_BYTES);
    expect(new Uint32Array(buf)[3]).toBe(0);
    const f = new Float32Array(buf);
    const u = new Uint32Array(buf);
    expect(f[0]).toBe(0.5);
    expect(u[1]).toBe(1);
    expect(u[2]).toBe(0);
    const at = (off: number, a: Float32Array) => expect(Array.from(f.slice(off / 4, off / 4 + a.length))).toEqual(Array.from(a));
    at(16, gradeUniform(layer.grade));
    at(48, transformUniform(layer.transform));
    at(80, new Float32Array([0.75, 33, 0, 0]));
    at(96, keyUniform(undefined));
    at(128, effectsUniform(layer.effects));
    at(144, maskUniform(layer.mask));
    at(176, lumaKeyUniform(undefined));
    at(192, grainUniform(layer.effects, 1.5));
    at(208, wheelUniform(layer.grade));
  });

  it("turns on motion blur with the change in placement around the frame", () => {
    const t = (x: number, scale: number, rotation: number) => ({ x, y: 0, scale, rotation, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 });
    const motion = { from: t(-50, 1000, 0), now: t(0, 1000, 0), to: t(50, 2000, 900) };
    const buf = layerUniform({ opacity: 1, blend: "normal", transform: motion.now, motion }, 0, 2);
    expect(new Uint32Array(buf)[3]).toBe(1);
    const m = Array.from(new Float32Array(buf).slice(272 / 4, 304 / 4));
    expect(m.slice(0, 4).map((v) => +v.toFixed(4))).toEqual([-0.05, 0, 1, 0]);
    expect(m.slice(4, 8).map((v) => +v.toFixed(4))).toEqual([0.05, 0, 2, +(Math.PI / 2).toFixed(4)]);
    expect(motionUniform(undefined)).toBeUndefined();
  });

  it("drops the transform for adjustment layers", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", adjust: true, transform: { x: 99 } as never }, 0, 2));
    expect(Array.from(f.slice(12, 20))).toEqual(Array.from(transformUniform(undefined)));
    expect(new Uint32Array(f.buffer)[2]).toBe(1);
  });
});
