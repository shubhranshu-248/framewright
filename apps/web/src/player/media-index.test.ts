import { describe, expect, it } from "vitest";
import type { MediaView } from "@framewright/engine-wasm";
import { mediaOf } from "./media-index";

const m = (id: string): MediaView => ({ id, name: id }) as MediaView;

describe("mediaOf", () => {
  it("finds media by id and misses unknown ids", () => {
    const view = { media: [m("a"), m("b")] };
    expect(mediaOf(view, "b")?.name).toBe("b");
    expect(mediaOf(view, "c")).toBeUndefined();
  });

  it("follows a new media list after the project changes", () => {
    const first = { media: [m("a")] };
    expect(mediaOf(first, "b")).toBeUndefined();
    const next = { media: [...first.media, m("b")] };
    expect(mediaOf(next, "b")?.name).toBe("b");
  });
});
