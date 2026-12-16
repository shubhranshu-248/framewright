import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { emojiEdits, emojiFor, emojify } from "./caption-emoji";

describe("emoji captions", () => {
  it("finds the emoji for a word and its forms", () => {
    expect(emojiFor("Fire!")).toBe("🔥");
    expect(emojiFor("laughing")).toBe("😂");
    expect(emojiFor("rockets")).toBe("🚀");
    expect(emojiFor("studies")).toBe("📚");
    expect(emojiFor("table")).toBeUndefined();
    expect(emojiFor("a")).toBeUndefined();
  });
  it("adds one emoji to the last word that fits, keeping word count and spacing", () => {
    expect(emojify("I love this money trick")).toBe("I love this money💰 trick");
    expect(emojify("nothing here")).toBe("nothing here");
    expect(emojify("already 🔥 hot")).toBe("already 🔥 hot");
    expect(emojify("Line one\nso funny.")).toBe("Line one\nso funny.😂");
  });
  it("edits only the chosen track's captions", () => {
    const view = {
      tracks: [
        { id: "cap", kind: "video", clips: [
          { id: "a", title: { text: "this is fire" } },
          { id: "b", title: { text: "plain words" } },
        ] },
        { id: "other", kind: "video", clips: [{ id: "c", title: { text: "so funny" } }] },
      ],
    } as unknown as ProjectView;
    expect(emojiEdits(view, "cap").map(([id, t]) => [id, t.text])).toEqual([["a", "this is fire🔥"]]);
  });
});
