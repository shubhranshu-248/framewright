import { describe, expect, it } from "vitest";
import { EMOJI_FONTS, EMOJI_GROUPS, insertEmoji } from "./emoji";
import { titleFont } from "./title";
import { letters } from "./title-anim";

describe("title emoji", () => {
  it("puts the emoji at the caret or over the selection", () => {
    expect(insertEmoji("Hello world", "🔥", 5)).toEqual({ text: "Hello🔥 world", caret: 7 });
    expect(insertEmoji("Hello world", "🔥", 6, 11)).toEqual({ text: "Hello 🔥", caret: 8 });
    expect(insertEmoji("Hi", "✨")).toEqual({ text: "Hi✨", caret: 3 });
    expect(insertEmoji("Hi", "✨", 99, 120).text).toBe("Hi✨");
  });

  it("draws titles with the colour emoji fonts after the text fonts", () => {
    const style = { text: "Go 🚀", size: 100, color: "#fff", x: 500, y: 500, align: "center" } as Parameters<typeof titleFont>[0];
    const font = titleFont(style, 1080);
    expect(font).toContain(EMOJI_FONTS);
    expect(font.indexOf("Space Grotesk")).toBeLessThan(font.indexOf("Segoe UI Emoji"));
  });

  it("counts each emoji as one letter for letter-by-letter animations", () => {
    expect(letters("👍🏽❤️ok")).toEqual(["👍🏽", "❤️", "o", "k"]);
  });

  it("has no repeated emoji in the picker", () => {
    const all = EMOJI_GROUPS.flatMap((g) => g.emoji);
    expect(new Set(all).size).toBe(all.length);
    for (const e of all) expect(letters(e)).toHaveLength(1);
  });
});
