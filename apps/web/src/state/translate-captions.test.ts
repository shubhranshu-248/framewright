import { describe, expect, it } from "vitest";
import { flatten, relayout, translatedName } from "./translate-captions";

describe("translated caption layout", () => {
  it("sends one line per caption", () => {
    expect(flatten("Hello there,\n  how are you?")).toBe("Hello there, how are you?");
  });
  it("keeps a one-line caption on one line", () => {
    expect(relayout("नमस्ते, आप कैसे हैं?", "Hello, how are you?")).toBe("नमस्ते, आप कैसे हैं?");
  });
  it("balances a two-line caption over two lines", () => {
    const out = relayout("Ich habe heute einen sehr langen Satz für dich geschrieben", "I wrote a very long\nsentence for you today");
    expect(out.split("\n")).toHaveLength(2);
    const [a, b] = out.split("\n");
    expect(Math.abs(a!.length - b!.length)).toBeLessThan(15);
  });
  it("leaves text without spaces on one line", () => {
    expect(relayout("你好，你今天怎么样", "Hello, how are\nyou today")).toBe("你好，你今天怎么样");
  });
  it("names the new track after the language", () => {
    expect(translatedName("Captions (English)", "hi")).toBe("Captions (Hindi)");
    expect(translatedName("Interview", "fr")).toBe("Interview (French)");
  });
});
