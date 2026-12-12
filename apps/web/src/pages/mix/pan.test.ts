import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { audioClipsFrom, clipOut } from "../../player/audio";
import { panLabel } from "./Pan";

describe("stereo pan", () => {
  it("labels the centre and each side", () => {
    expect(panLabel(0)).toBe("C");
    expect(panLabel(-40)).toBe("L40");
    expect(panLabel(100)).toBe("R100");
    expect(panLabel(0.4)).toBe("C");
  });
  it("carries clip and track pan to the mixer as -1..1", () => {
    const view: ProjectView = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [{ id: "a", name: "a", fingerprint: "c", duration: 9 * S, hasVideo: false, hasAudio: true }],
      tracks: [
        { id: "t1", kind: "audio", name: "A1", pan: -50, clips: [
          { id: "1", media: "a", start: 0, sourceIn: 0, duration: 2 * S, opacity: 1000, blend: "normal", volumeMb: 0, pan: 25, fadeIn: 0, fadeOut: 0, dissolve: 0 },
        ] },
        { id: "t2", kind: "audio", name: "A2", clips: [
          { id: "2", media: "a", start: 0, sourceIn: 0, duration: 2 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 },
        ] },
      ],
    };
    const [a, b] = audioClipsFrom(view, 0);
    expect(a).toMatchObject({ pan: 0.25, trackPan: -0.5 });
    expect(b!.pan).toBeUndefined();
    expect(b!.trackPan).toBeUndefined();
  });
  it("puts a panner between a panned clip and its track only when needed", () => {
    const links: [string, string][] = [];
    const node = (name: string) => ({ name, pan: { value: 0 }, connect: (to: { name: string }) => links.push([name, to.name]) });
    const ctx = { createStereoPanner: () => node("panner") } as unknown as BaseAudioContext;
    const gain = node("gain") as unknown as AudioNode;
    const bus = node("bus") as unknown as AudioNode;
    expect(clipOut(ctx, gain, {}, bus)).toEqual([]);
    expect(links).toEqual([["gain", "bus"]]);
    links.length = 0;
    const [p] = clipOut(ctx, gain, { pan: -1 }, bus) as unknown as { pan: { value: number } }[];
    expect(p!.pan.value).toBe(-1);
    expect(links).toEqual([
      ["panner", "bus"],
      ["gain", "panner"],
    ]);
  });
});
