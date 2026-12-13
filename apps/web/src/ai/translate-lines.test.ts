import { describe, expect, it } from "vitest";
import { translateLines, type Translate } from "./translate-lines";

describe("translateLines", () => {
  it("sends every line on its own, keeps empty lines empty and the order", async () => {
    const calls: string[][] = [];
    const mt: Translate = async (texts) => {
      calls.push(texts);
      return texts.map((t) => ({ translation_text: ` ${t.toUpperCase()} ` }));
    };
    let ticks = 0;
    const out = await translateLines(mt, ["hello", "", "  ", "bye"], () => ticks++);
    expect(out).toEqual(["HELLO", "", "", "BYE"]);
    expect(calls).toEqual([["hello"], ["bye"]]);
    expect(ticks).toBe(4);
  });
});
