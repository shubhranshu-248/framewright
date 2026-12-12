import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { SOUND_EFFECTS, noiseSource, normalise } from "./sfx";
import { STICKERS, STICKER_COLORS, starPoints } from "./stickers";
import { effectWav, freeMediaName, freeVideoTrack } from "./add";

const RATE = 8000;

describe("sound effects", () => {
  it("are distinct, finite, peak at -3 dBFS and start and end silent", () => {
    expect(new Set(SOUND_EFFECTS.map((f) => f.id)).size).toBe(SOUND_EFFECTS.length);
    for (const fx of SOUND_EFFECTS) {
      const [l, r] = fx.render(RATE);
      expect(l.length, fx.id).toBe(Math.round(fx.secs * RATE));
      let peak = 0;
      let energy = 0;
      for (let i = 0; i < l.length; i++) {
        expect(Number.isFinite(l[i]!) && Number.isFinite(r[i]!), fx.id).toBe(true);
        peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
        energy += l[i]! * l[i]! + r[i]! * r[i]!;
      }
      expect(peak, fx.id).toBeCloseTo(10 ** (-3 / 20), 4);
      expect(energy / l.length, fx.id).toBeGreaterThan(1e-4);
      expect(Math.abs(l[0]!) + Math.abs(r[r.length - 1]!), fx.id).toBeLessThan(1e-6);
    }
  });
  it("sound the same every time", () => {
    const a = SOUND_EFFECTS.find((f) => f.id === "glitch")!.render(RATE)[0];
    const b = SOUND_EFFECTS.find((f) => f.id === "glitch")!.render(RATE)[0];
    expect(a).toEqual(b);
    const n = noiseSource(1);
    const xs = Array.from({ length: 1000 }, n);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...xs)).toBeLessThan(1);
  });
  it("the whoosh travels from left to right", () => {
    const [l, r] = SOUND_EFFECTS.find((f) => f.id === "whoosh")!.render(RATE);
    const rms = (x: Float32Array, a: number, b: number) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
    const q = l.length >> 2;
    expect(rms(l, 0, q)).toBeGreaterThan(rms(r, 0, q));
    expect(rms(r, 3 * q, l.length)).toBeGreaterThan(rms(l, 3 * q, l.length));
  });
  it("normalises silence safely and makes a WAV", () => {
    const z = normalise([new Float32Array(4), new Float32Array(4)]);
    expect([...z[0]]).toEqual([0, 0, 0, 0]);
    const wav = effectWav(SOUND_EFFECTS.find((f) => f.id === "click")!);
    expect(wav.type).toBe("audio/wav");
    expect(wav.size).toBeGreaterThan(44);
  });
});

describe("stickers", () => {
  it("are valid SVG in every colour", () => {
    for (const s of STICKERS)
      for (const c of STICKER_COLORS) {
        const svg = s.svg(c.hex);
        const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
        expect(doc.querySelector("parsererror"), `${s.id} ${c.id}`).toBeNull();
        expect(doc.documentElement.getAttribute("viewBox")).toBe("0 0 512 512");
        expect(svg.includes(c.hex) || s.id === "unused").toBe(true);
      }
  });
  it("makes star points alternating between the radii", () => {
    const pts = starPoints(5, 100, 50, 0, 0).split(" ").map((p) => p.split(",").map(Number) as [number, number]);
    expect(pts).toHaveLength(10);
    expect(Math.hypot(...pts[0]!)).toBeCloseTo(100, 0);
    expect(Math.hypot(...pts[1]!)).toBeCloseTo(50, 0);
  });
});

describe("placing library items", () => {
  const view = {
    media: [{ id: "m", name: "Whoosh.wav" }, { id: "n", name: "Whoosh 2.wav" }],
    tracks: [
      { id: "v1", kind: "video", clips: [{ start: 0, duration: 10 * S }] },
      { id: "v2", kind: "video", clips: [{ start: 4 * S, duration: 2 * S }] },
      { id: "v3", kind: "video", locked: true, clips: [] },
    ],
  } as unknown as ProjectView;
  it("picks a free name", () => {
    expect(freeMediaName(view, "Whoosh", "wav")).toBe("Whoosh 3.wav");
    expect(freeMediaName(view, "Pop", "wav")).toBe("Pop.wav");
  });
  it("puts stickers on the highest free, unlocked video track", () => {
    expect(freeVideoTrack(view, 0, 3)).toBe("v2");
    expect(freeVideoTrack(view, 3, 3)).toBeNull();
    expect(freeVideoTrack(view, 6, 3)).toBe("v2");
  });
});
