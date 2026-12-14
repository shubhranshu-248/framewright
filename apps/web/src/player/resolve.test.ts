import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { timecode, timelineEnd, videoAt, videoLayersAt } from "./resolve";

const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [
      { id: "a", media: "m1", start: 0, sourceIn: 2 * S, duration: 5 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 },
      { id: "b", media: "m2", start: 5 * S, sourceIn: 0, duration: 3 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 },
    ] },
    { id: "a1", kind: "audio", name: "A1", clips: [{ id: "x", media: "m3", start: 0, sourceIn: 0, duration: 12 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }] },
    { id: "v2", kind: "video", name: "V2", clips: [{ id: "c", media: "m4", start: 6 * S, sourceIn: S, duration: S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }] },
  ],
};

describe("timeline lookup", () => {
  it("maps timeline time to source time", () => {
    expect(videoAt(view, 1)).toMatchObject({ clipId: "a", mediaId: "m1", sourceSecs: 3 });
    expect(videoAt(view, 5)).toMatchObject({ clipId: "b", sourceSecs: 0 });
  });
  it("lets the upper video track cover the lower one", () => {
    expect(videoAt(view, 6.5)).toMatchObject({ clipId: "c", sourceSecs: 1.5 });
    expect(videoAt(view, 7.5)).toMatchObject({ clipId: "b" });
  });
  it("lists every layer under the playhead, bottom first", () => {
    expect(videoLayersAt(view, 6.5).map((l) => l.clipId)).toEqual(["b", "c"]);
    expect(videoLayersAt(view, 6.5)[1]).toMatchObject({ opacity: 1, blend: "normal", sourceSecs: 1.5 });
    expect(videoLayersAt(view, 9)).toEqual([]);
  });
  it("returns null in gaps and after the end", () => {
    expect(videoAt(view, 9)).toBeNull();
    expect(timelineEnd(view)).toBe(12);
  });
  it("formats timecode at the project rate", () => {
    expect(timecode(0, 30, 1)).toBe("00:00:00:00");
    expect(timecode(61.5, 30, 1)).toBe("00:01:01:15");
    expect(timecode(3600 + 1 / 30, 30, 1)).toBe("01:00:00:01");
  });
  it("dissolves from the clip before the cut", () => {
    const v1 = view.tracks[0]!;
    const withDissolve: ProjectView = {
      ...view,
      media: [{ id: "m1", name: "a", fingerprint: "a", duration: 7.5 * S, hasVideo: true, hasAudio: false }] as ProjectView["media"],
      tracks: [{ ...v1, clips: [v1.clips[0]!, { ...v1.clips[1]!, dissolve: 2 * S }] }],
    };
    // Before the cut, the outgoing clip's decoder is told to run on past it.
    expect(videoLayersAt(withDissolve, 4)[0]).toMatchObject({ clipId: "a", clipEndSecs: 7 });
    // Halfway: the outgoing clip underneath at full strength, the new one at half.
    const mid = videoLayersAt(withDissolve, 6);
    expect(mid.map((l) => [l.clipId, l.opacity])).toEqual([["a", 1], ["b", 0.5]]);
    // Source time carries on past the out point but holds at the end of the media.
    expect(mid[0]!.sourceSecs).toBeCloseTo(7.5 - 1e-3);
    expect(videoLayersAt(withDissolve, 5.5)[0]!.sourceSecs).toBeCloseTo(7.5);
    expect(videoLayersAt(withDissolve, 7).map((l) => l.clipId)).toEqual(["b"]);
    // A gap before the clip means there is nothing to dissolve from.
    const gapped: ProjectView = { ...withDissolve, tracks: [{ ...v1, clips: [v1.clips[0]!, { ...v1.clips[1]!, start: 6 * S, dissolve: 2 * S }] }] };
    expect(videoLayersAt(gapped, 6.5).map((l) => [l.clipId, l.opacity])).toEqual([["b", 1]]);
  });
});

describe("hidden tracks", () => {
  it("leave the picture out", () => {
    const hidden: ProjectView = { ...view, tracks: view.tracks.map((t) => (t.id === "v2" ? { ...t, hidden: true } : t)) };
    expect(videoLayersAt(hidden, 6.5).map((l) => l.clipId)).toEqual(["b"]);
    expect(videoAt(hidden, 6.5)).toMatchObject({ clipId: "b" });
  });
});

describe("clip speed in the viewer", () => {
  it("shows media at the clip's speed", async () => {
    const { videoLayersAt } = await import("./resolve");
    const S = 705_600_000;
    const view = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
      media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: false }],
      tracks: [{ id: "t", kind: "video", name: "V1", clips: [
        { id: "c", media: "m", start: 10 * S, sourceIn: 5 * S, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, speed: 2500 },
      ] }],
    } as unknown as import("@framewright/engine-wasm").ProjectView;
    const [hit] = videoLayersAt(view, 12);
    expect(hit!.sourceSecs).toBeCloseTo(10); // 5 + 2 s × 2.5
    expect(hit!.speed).toBe(2.5);
  });
});

describe("dip transitions", () => {
  it("covers the old picture with the colour, then raises the new one over it", async () => {
    const { videoLayersAt } = await import("./resolve");
    const S = 705_600_000;
    const base = { opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 };
    const view = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
      media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: false }],
      tracks: [{ id: "t", kind: "video", name: "V1", clips: [
        { id: "a", media: "m", start: 0, sourceIn: 0, duration: 4 * S, ...base, dissolve: 0 },
        { id: "b", media: "m", start: 4 * S, sourceIn: 0, duration: 4 * S, ...base, dissolve: 2 * S, dissolveKind: "black" },
      ] }],
    } as unknown as import("@framewright/engine-wasm").ProjectView;
    const early = videoLayersAt(view, 4.5);
    expect(early.map((h) => h.solid ?? h.clipId)).toEqual(["a", "#000000"]);
    expect(early[1]!.opacity).toBeCloseTo(0.5);
    const late = videoLayersAt(view, 5.5);
    expect(late.map((h) => h.solid ?? h.clipId)).toEqual(["#000000", "b"]);
    expect(late[1]!.opacity).toBeCloseTo(0.5);
    expect(videoLayersAt(view, 6.5).map((h) => h.clipId)).toEqual(["b"]);
  });
});

describe("moving transitions", () => {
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

  it("pushes the old picture out as the new one comes in, both whole", () => {
    const [a, b] = videoLayersAt(withKind("push-left"), 5);
    expect([a!.clipId, b!.clipId]).toEqual(["a", "b"]);
    expect(b!.opacity).toBe(1);
    // Halfway (eased): the old picture is half a frame left, the new one half a frame right.
    expect(a!.transform!.x).toBe(-500);
    expect(b!.transform!.x).toBe(500);
  });

  it("slides the new picture over a still old one", () => {
    const [a, b] = videoLayersAt(withKind("slide-up"), 4.5);
    expect(a!.transform).toBeUndefined();
    expect(b!.transform!.y).toBeLessThan(0);
    expect(b!.transform!.x).toBe(0);
  });

  it("wipes by cropping the new picture from the side it travels towards", () => {
    const [, b] = videoLayersAt(withKind("wipe-left"), 5);
    expect(b!.transform!.cropLeft).toBe(500);
    expect(b!.transform!.cropRight).toBe(0);
    const [, down] = videoLayersAt(withKind("wipe-down"), 5);
    expect(down!.transform!.cropBottom).toBe(500);
  });

  it("zooms the new picture up from the centre", () => {
    const [, b] = videoLayersAt(withKind("zoom"), 5);
    expect(b!.transform!.scale).toBe(500);
    expect(videoLayersAt(withKind("zoom"), 6.5).map((h) => h.clipId)).toEqual(["b"]);
  });

  it("is over once the transition ends", () => {
    const after = videoLayersAt(withKind("push-right"), 6);
    expect(after.map((h) => h.clipId)).toEqual(["b"]);
    expect(after[0]!.transform).toBeUndefined();
  });
});

describe("transitionMove", () => {
  it("keeps clip crops and offsets under the move", async () => {
    const { moveTransform, transitionMove } = await import("./resolve");
    const m = transitionMove("wipe-right", 0.5)!;
    const t = moveTransform({ x: 100, y: 0, scale: 800, rotation: 0, cropLeft: 200, cropRight: 0, cropTop: 0, cropBottom: 0 }, m.incoming);
    expect(t).toMatchObject({ x: 100, scale: 800, cropLeft: 200, cropRight: 500 });
    expect(transitionMove("cross", 0.5)).toBeNull();
    expect(transitionMove("black", 0.5)).toBeNull();
  });
});

describe("motion blur", () => {
  const still = { x: 0, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
  const moving = (motionBlur?: number): ProjectView => {
    const a = view.tracks[0]!.clips[0]!;
    const keys = [
      { at: 2 * S, transform: still },
      { at: 4 * S, transform: { ...still, x: 600 } },
    ];
    return { ...view, tracks: [{ ...view.tracks[0]!, clips: [{ ...a, transformKeys: keys, ...(motionBlur ? { motionBlur } : {}) }] }] };
  };
  it("spans half a frame either side at a 180 degree shutter", () => {
    const m = videoLayersAt(moving(500), 1)[0]!.motion!;
    expect(m.now.x).toBeCloseTo(300);
    // Keyframed placement is whole thousandths.
    expect(Math.abs(m.from.x - (300 - 300 / 120))).toBeLessThanOrEqual(1);
    expect(Math.abs(m.to.x - (300 + 300 / 120))).toBeLessThanOrEqual(1);
  });
  it("is off unless set, and when the picture holds still", () => {
    expect(videoLayersAt(moving(), 1)[0]!.motion).toBeUndefined();
    expect(videoLayersAt(moving(500), 3)[0]!.motion).toBeUndefined();
  });
});
