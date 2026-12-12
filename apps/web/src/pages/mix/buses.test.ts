import { describe, expect, it } from "vitest";
import type { MixBusView, ProjectView } from "@framewright/engine-wasm";
import { nextBusName, sendChoices } from "./Buses";
import { audioClipsFrom, mixBusSpecs } from "../../player/audio";

const bus = (id: string, name: string, extra: Partial<MixBusView> = {}): MixBusView => ({
  id,
  name,
  volumeMb: 0,
  muted: false,
  eq: [0, 0, 0],
  compressor: false,
  clean: false,
  deEss: false,
  reverb: false,
  limiter: false,
  ...extra,
});

describe("mix buses", () => {
  it("names new buses after the first free number", () => {
    expect(nextBusName([])).toBe("Bus 1");
    expect(nextBusName([{ name: "Bus 1" }, { name: "bus 3" }])).toBe("Bus 2");
  });

  it("offers every bus but the track's own output as a send", () => {
    const buses = [bus("x1", "Dialogue"), bus("x2", "Reverb")];
    expect(sendChoices(buses, "x1").map((b) => b.id)).toEqual(["x2"]);
    expect(sendChoices(buses, undefined).map((b) => b.id)).toEqual(["x1", "x2"]);
  });

  it("carries a track's routing onto its clips, muted buses at zero gain", () => {
    const view = {
      name: "T",
      fpsNum: 30,
      fpsDen: 1,
      width: 1920,
      height: 1080,
      sampleRate: 48000,
      media: [{ id: "m", name: "a.wav", fingerprint: "f", duration: 705_600_000 * 4, hasVideo: false, hasAudio: true, still: false }],
      tracks: [
        {
          id: "a1",
          kind: "audio",
          name: "A1",
          outBus: "x1",
          sendBus: "x2",
          sendMb: -600,
          clips: [{ id: "c", media: "m", start: 0, sourceIn: 0, duration: 705_600_000 }],
        },
      ],
      markers: [],
      luts: [],
      mixBuses: [bus("x1", "Dialogue", { volumeMb: -300, compressor: true }), bus("x2", "Reverb", { muted: true, reverb: true })],
    } as unknown as ProjectView;
    const specs = mixBusSpecs(view);
    expect(specs.get("x2")!.gain).toBe(0);
    expect(specs.get("x1")!.fx.compressor).toBe(true);
    const [clip] = audioClipsFrom(view, 0);
    expect(clip!.outBus?.id).toBe("x1");
    expect(clip!.outBus!.gain).toBeCloseTo(10 ** (-3 / 20));
    expect(clip!.sendBus?.id).toBe("x2");
    expect(clip!.sendGain).toBeCloseTo(10 ** (-6 / 20));
  });
});
