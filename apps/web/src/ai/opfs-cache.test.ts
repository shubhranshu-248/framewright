import { describe, expect, it } from "vitest";
import { cachePath } from "./opfs-cache";

describe("cachePath", () => {
  it("keeps each Hugging Face model in its own folder", () => {
    expect(cachePath("https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main/onnx/encoder_model.onnx")).toEqual({
      dir: "whisper-base_timestamped",
      parts: ["onnx", "encoder_model.onnx"],
    });
    expect(cachePath("https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main/config.json")).toEqual({ dir: "whisper-base_timestamped", parts: ["config.json"] });
  });

  it("puts the ONNX Runtime engine in one folder", () => {
    expect(cachePath("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0/dist/ort-wasm-simd-threaded.asyncify.wasm")).toEqual({ dir: "onnx-runtime", parts: ["ort-wasm-simd-threaded.asyncify.wasm"] });
  });

  it("keeps the text-to-speech pronunciation data in one folder", () => {
    expect(cachePath("https://cdn.jsdelivr.net/npm/misaki-js@0.2.0/data/us_gold.json")).toEqual({ dir: "misaki-js", parts: ["us_gold.json"] });
    expect(cachePath("https://cdn.jsdelivr.net/npm/misaki-js@0.2.0/src/index.js")).toBeNull();
  });

  it("refuses anything else", () => {
    expect(cachePath("/models/onnx-community/whisper-base/config.json")).toBeNull();
    expect(cachePath("https://example.com/x.bin")).toBeNull();
    expect(cachePath("https://huggingface.co/a/b/resolve/main/../../etc")).toBeNull();
  });
});
