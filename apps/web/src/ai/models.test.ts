import { describe, expect, it } from "vitest";
import { asrDeviceFor, asrModel, defaultAsrModel } from "./models";

const rtx = { webgpu: true, discrete: true };
const igpu = { webgpu: true, discrete: false };
const cpu = { webgpu: false, discrete: false };

describe("where each speech model runs (ADR-011 measurements)", () => {
  it("runs Fast on the processor everywhere: quicker than any GPU for it", () => {
    for (const hw of [rtx, igpu, cpu]) expect(asrDeviceFor(asrModel("fast"), hw)).toBe("wasm");
  });
  it("runs Balanced on a graphics card only when it is a real one", () => {
    expect(asrDeviceFor(asrModel("balanced"), rtx)).toBe("webgpu");
    expect(asrDeviceFor(asrModel("balanced"), igpu)).toBe("wasm");
    expect(asrDeviceFor(asrModel("balanced"), cpu)).toBe("wasm");
  });
  it("needs WebGPU for Best", () => {
    expect(asrDeviceFor(asrModel("best"), rtx)).toBe("webgpu");
    expect(asrDeviceFor(asrModel("best"), cpu)).toBeNull();
  });
  it("offers Best first on a graphics card, Fast otherwise", () => {
    expect(defaultAsrModel(rtx)).toBe("best");
    expect(defaultAsrModel(igpu)).toBe("fast");
    expect(defaultAsrModel(cpu)).toBe("fast");
  });
});

describe("matteDeviceFor", () => {
  it("uses WebGPU only with a graphics card of its own", async () => {
    const { matteDeviceFor } = await import("./models");
    expect(matteDeviceFor({ webgpu: true, discrete: true })).toBe("webgpu");
    expect(matteDeviceFor({ webgpu: true, discrete: false })).toBe("wasm");
    expect(matteDeviceFor({ webgpu: false, discrete: false })).toBe("wasm");
  });
});
