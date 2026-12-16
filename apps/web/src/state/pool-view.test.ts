import { describe, expect, it } from "vitest";
import type { MediaView } from "@framewright/engine-wasm";
import { sortMedia, usePoolView } from "./pool-view";

const m = (name: string, duration: number, extra: Partial<MediaView> = {}): MediaView => ({ id: name, name, fingerprint: `v1:${name}`, duration, hasVideo: true, hasAudio: true, ...extra }) as MediaView;
const list = [m("clip 10.mp4", 5), m("clip 2.mp4", 9, { rating: 3 }), m("song.mp3", 30, { hasVideo: false }), m("a.jpg", 5, { still: true, rating: 5 }), m("Compound 1", 4, { fingerprint: "seq:s" })];

describe("pool order", () => {
  it("sorts by name with numbers in order, length, kind and rating", () => {
    const names = (s: Parameters<typeof sortMedia>[1]) => sortMedia(list, s).map((x) => x.name);
    expect(names("added")).toEqual(list.map((x) => x.name));
    expect(names("name")).toEqual(["a.jpg", "clip 2.mp4", "clip 10.mp4", "Compound 1", "song.mp3"]);
    expect(names("duration")).toEqual(["song.mp3", "clip 2.mp4", "clip 10.mp4", "a.jpg", "Compound 1"]);
    expect(names("kind")).toEqual(["clip 2.mp4", "clip 10.mp4", "a.jpg", "song.mp3", "Compound 1"]);
    expect(names("rating")).toEqual(["a.jpg", "clip 2.mp4", "clip 10.mp4", "song.mp3", "Compound 1"]);
  });

  it("remembers the choice on this device", () => {
    usePoolView.getState().set({ sort: "name", grid: true });
    expect(JSON.parse(localStorage.getItem("fw.poolView")!)).toEqual({ sort: "name", grid: true });
  });
});
