import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { countIn, replaceIn, replacements, titleMatches } from "./find-replace";

const plain = { matchCase: false, wholeWord: false };
const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, media: "", sourceIn: 0, duration: 2 * S };
const view = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, media: [],
  tracks: [
    { id: "v2", kind: "video", name: "V2", clips: [
      { id: "b", start: 4 * S, ...base, title: { text: "Thanks for watching Framewrite" } },
      { id: "a", start: 0, ...base, title: { text: "framewrite is fast. FRAMEWRITE!" } },
      { id: "c", start: 8 * S, ...base, title: { text: "No match here" } },
    ] },
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "m", start: 0, ...base, media: "m1" }] },
  ],
} as unknown as ProjectView;

describe("find and replace in titles", () => {
  it("counts matches, ignoring case unless asked", () => {
    expect(countIn("Cat cat CAT", "cat", plain)).toBe(3);
    expect(countIn("Cat cat CAT", "cat", { ...plain, matchCase: true })).toBe(1);
    expect(countIn("cat category", "cat", { ...plain, wholeWord: true })).toBe(1);
    expect(countIn("a.b axb", "a.b", plain)).toBe(1);
    expect(countIn("anything", "", plain)).toBe(0);
  });
  it("keeps whole words in other scripts too", () => {
    expect(countIn("नमस्ते नमस्तेजी", "नमस्ते", { ...plain, wholeWord: true })).toBe(1);
  });
  it("follows the case of each hit unless match case is on", () => {
    expect(replaceIn("framewrite Framewrite FRAMEWRITE", "framewrite", "framewright", plain)).toBe("framewright Framewright FRAMEWRIGHT");
    expect(replaceIn("Framewrite", "framewrite", "framewright", { ...plain, matchCase: true })).toBe("Framewrite");
    expect(replaceIn("$5 off", "$5", "$10", plain)).toBe("$10 off");
  });
  it("lists titles in timeline order and builds the changes", () => {
    const m = titleMatches(view, "framewrite", plain);
    expect(m.map((x) => [x.clipId, x.count, x.start])).toEqual([["a", 2, 0], ["b", 1, 4]]);
    const r = replacements(view, "framewrite", "Framewright", plain);
    expect(r.map(([id, t]) => [id, t.text])).toEqual([
      ["b", "Thanks for watching Framewright"],
      ["a", "Framewright is fast. FRAMEWRIGHT!"],
    ]);
    expect(replacements(view, "framewrite", "x", plain, new Set(["b"])).map(([id]) => id)).toEqual(["b"]);
  });
});
