import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { replaceWithConstant } from "./onnx-patch";

const model = new Uint8Array(readFileSync(join(process.cwd(), "src/ai/__fixtures__/double-chain.onnx")));

describe("ONNX patch", () => {
  it("replaces a float64-built tensor with a constant and drops what only fed it", () => {
    const w = new Float32Array(16).fill(2);
    const { model: out, removed } = replaceWithConstant(model, "w", [16], w);
    // Shape, ConstantOfShape, Add, Mul, Clip, Cast
    expect(removed).toBe(6);
    const s = new TextDecoder("latin1").decode(out);
    expect(s).not.toContain("/real_istft/ConstantOfShape");
    expect(s).toContain("/out/Div");
    expect(out.length).toBeLessThan(model.length + 16 * 4 + 64);
  });
  it("refuses a tensor no node makes", () => {
    expect(() => replaceWithConstant(model, "nope", [1], new Float32Array(1))).toThrow(/no node makes/);
    expect(replaceWithConstant(model, "nope", [1], new Float32Array(1), { ifPresent: true })).toEqual({ model, removed: 0 });
  });
});
