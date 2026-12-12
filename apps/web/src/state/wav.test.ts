import { describe, expect, it } from "vitest";
import { encodeWav, joinChunks } from "./wav";

describe("wav recording", () => {
  it("writes a PCM header and clipped 16-bit samples", async () => {
    const blob = encodeWav([new Float32Array([0, 0.5, -1, 2])], 48000);
    const v = new DataView(await blob.arrayBuffer());
    expect(blob.size).toBe(44 + 8);
    expect(String.fromCharCode(v.getUint8(8), v.getUint8(9), v.getUint8(10), v.getUint8(11))).toBe("WAVE");
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getInt16(46, true)).toBe(Math.floor(0.5 * 0x7fff));
    expect(v.getInt16(48, true)).toBe(-0x8000);
    expect(v.getInt16(50, true)).toBe(0x7fff);
  });

  it("joins chunks in order", () => {
    expect(Array.from(joinChunks([new Float32Array([1, 2]), new Float32Array([3])]))).toEqual([1, 2, 3]);
  });
});

describe("voice-over placement", () => {
  it("picks the first audio track free over the take", async () => {
    const { freeAudioTrack } = await import("./voiceover");
    const S = 705_600_000;
    const clip = (start: number, d: number) => ({ id: `c${start}`, start: start * S, duration: d * S });
    const view = {
      tracks: [
        { id: "v", kind: "video", clips: [] },
        { id: "a1", kind: "audio", clips: [clip(0, 10)] },
        { id: "a2", kind: "audio", clips: [clip(12, 4)] },
      ],
    } as unknown as import("@framewright/engine-wasm").ProjectView;
    expect(freeAudioTrack(view, 4, 2)).toBe("a2");
    expect(freeAudioTrack(view, 10, 2)).toBe("a1");
    expect(freeAudioTrack(view, 9, 4)).toBeNull();
  });
});
