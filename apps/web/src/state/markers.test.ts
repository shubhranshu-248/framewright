import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { chapterTime, markerCutTimes, markerEnd, neighbourMarker, reviewNotes, reviewNotesText, youtubeChapters } from "./markers";

const mk = (at: number, name: string) => ({ id: name, at: at * S, name });

describe("markers", () => {
  it("writes chapter times the way YouTube reads them", () => {
    expect(chapterTime(0)).toBe("00:00");
    expect(chapterTime(75.9)).toBe("01:15");
    expect(chapterTime(3723)).toBe("1:02:03");
  });
  it("makes a chapter list and passes YouTube's rules", () => {
    const r = youtubeChapters([mk(0, "Intro"), mk(30, "Setup"), mk(95, "Build")], 300);
    expect(r.text).toBe("00:00 Intro\n00:30 Setup\n01:35 Build");
    expect(r.problems).toEqual([]);
  });
  it("names what breaks the rules", () => {
    const r = youtubeChapters([mk(5, "A"), mk(10, "B")], 100);
    expect(r.problems).toEqual([
      "The first chapter must start at 00:00: put a marker at the very start.",
      "YouTube needs at least 3 chapters; there are 2.",
      '"A" lasts under 10 seconds.',
    ]);
    expect(youtubeChapters([], 10).problems).toHaveLength(1);
  });
  it("finds the next and previous marker", () => {
    const m = [mk(1, "a"), mk(5, "b"), mk(9, "c")];
    expect(neighbourMarker(m, 5, 1)).toBe(9);
    expect(neighbourMarker(m, 5, -1)).toBe(1);
    expect(neighbourMarker(m, 9, 1)).toBeNull();
    expect(neighbourMarker(m, 0.5, -1)).toBeNull();
  });
  it("lists review notes as text", () => {
    const S = 705_600_000;
    const ms = [
      { id: "a", at: 0, name: "Intro" },
      { id: "b", at: 65 * S, name: "Logo", note: "Cut off at the top\nmove it down", colour: "red" as const },
      { id: "c", at: 90 * S, name: "", note: "Music too loud", done: true },
    ];
    expect(reviewNotes(ms).map((m) => m.id)).toEqual(["b", "c"]);
    expect(reviewNotes(ms, true).map((m) => m.id)).toEqual(["b"]);
    expect(reviewNotesText(ms)).toBe("[01:05] Logo: Cut off at the top / move it down\n[01:30] Music too loud (done)");
  });
  it("writes a range marker's span and end", () => {
    const r = { id: "r", at: 65 * S, name: "Scene", length: 15 * S, note: "Too slow" };
    expect(markerEnd(r)).toBe(80);
    expect(markerEnd(mk(4, "p"))).toBe(4);
    expect(reviewNotesText([r])).toBe("[01:05-01:20] Scene: Too slow");
  });
  it("cuts at each marker and at range ends", () => {
    const r = { id: "r", at: 4 * S, name: "R", length: 2 * S };
    expect(markerCutTimes([mk(1, "a"), r, mk(6, "b")])).toEqual([1 * S, 4 * S, 6 * S]);
  });
});
