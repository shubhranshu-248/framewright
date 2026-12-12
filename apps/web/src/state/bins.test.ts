import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type MediaView, type ProjectView } from "@framewright/engine-wasm";
import { allTags, binsOf, matches, parseQuery, splitTags, stars, tagQuery, usedMedia, words } from "./bins";

const media: MediaView[] = [
  { id: "m1", name: "beach day.mp4", fingerprint: "f1", duration: 30 * S, hasVideo: true, hasAudio: true, rating: 5, tags: ["B-roll", "beach"] },
  { id: "m2", name: "interview.mov", fingerprint: "f2", duration: 300 * S, hasVideo: true, hasAudio: true, rating: 3, tags: ["Interview", "main cam"], note: "Retake at 2:10" },
  { id: "m3", name: "music.wav", fingerprint: "f3", duration: 120 * S, hasVideo: false, hasAudio: true },
  { id: "m4", name: "logo.png", fingerprint: "f4", duration: 5 * S, hasVideo: true, hasAudio: false, still: true, rating: 4 },
];
const view = {
  media,
  tracks: [{ id: "v1", kind: "video", name: "V1", clips: [{ id: "c", media: "m2" }] }],
  bins: [{ id: "b1", name: "Selects", query: "rating>=4 -kind:still" }],
} as unknown as ProjectView;
const ctx = { used: usedMedia(view), linked: new Set(["f1", "f2", "f4"]) };
const find = (q: string) => media.filter((m) => matches(m, parseQuery(q), ctx)).map((m) => m.id);

describe("media bins", () => {
  it("splits searches into words, keeping quotes together", () => {
    expect(words(`beach "main cam" tag:"main cam" -#beach  rating>=4`)).toEqual(["beach", "main cam", "tag:main cam", "-#beach", "rating>=4"]);
    expect(words("  ")).toEqual([]);
  });

  it("finds media by name, tag, note, kind, rating, length and use", () => {
    expect(find("")).toEqual(["m1", "m2", "m3", "m4"]);
    expect(find("BEACH")).toEqual(["m1"]);
    expect(find("#interview")).toEqual(["m2"]);
    expect(find(`tag:"main cam"`)).toEqual(["m2"]);
    expect(find("main")).toEqual(["m2"]);
    expect(find("note:retake")).toEqual(["m2"]);
    expect(find("kind:video")).toEqual(["m1", "m2"]);
    expect(find("kind:audio")).toEqual(["m3"]);
    expect(find("kind:still")).toEqual(["m4"]);
    expect(find("rating>=4")).toEqual(["m1", "m4"]);
    expect(find("rating:3")).toEqual(["m2"]);
    expect(find("stars<1")).toEqual(["m3"]);
    expect(find("dur>60")).toEqual(["m2", "m3"]);
    expect(find("dur<=5")).toEqual(["m4"]);
    expect(find("unused")).toEqual(["m1", "m3", "m4"]);
    expect(find("used")).toEqual(["m2"]);
    expect(find("offline")).toEqual(["m3"]);
    expect(find("rating>=4 -kind:still")).toEqual(["m1"]);
    expect(find("-#b-roll kind:video")).toEqual(["m2"]);
  });

  it("lists built-in, tag and smart bins", () => {
    expect(allTags(view)).toEqual(["B-roll", "beach", "Interview", "main cam"]);
    const b = binsOf(view);
    expect(b.builtIn[0]!.key).toBe("all");
    expect(b.tags.map((t) => [t.key, t.query])).toContainEqual(["tag:main cam", 'tag:"main cam"']);
    expect(b.smart).toEqual([{ key: "b1", name: "Selects", query: "rating>=4 -kind:still", smart: true }]);
    expect(tagQuery("x")).toBe("tag:x");
  });

  it("reads typed tags and draws stars", () => {
    expect(splitTags(" interview, ,b-roll ,")).toEqual(["interview", "b-roll"]);
    expect(stars(3)).toBe("★★★");
    expect(stars(9)).toBe("★★★★★");
  });
});
