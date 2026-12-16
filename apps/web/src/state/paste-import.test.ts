import { describe, expect, it } from "vitest";
import { isPasteMedia, namePasted, pastedFiles } from "./paste-import";

const when = new Date(2026, 11, 16, 9, 5, 7);

function transfer(files: File[], viaItems = false): DataTransfer {
  return {
    files: viaItems ? [] : files,
    items: files.map((f) => ({ kind: "file", getAsFile: () => f })),
  } as unknown as DataTransfer;
}

describe("paste import", () => {
  it("takes pictures, video, sound and subtitles but not text", () => {
    expect(isPasteMedia(new File(["x"], "a.png", { type: "image/png" }))).toBe(true);
    expect(isPasteMedia(new File(["x"], "a.mp4", { type: "video/mp4" }))).toBe(true);
    expect(isPasteMedia(new File(["x"], "a.wav", { type: "audio/wav" }))).toBe(true);
    expect(isPasteMedia(new File(["x"], "a.srt", { type: "" }))).toBe(true);
    expect(isPasteMedia(new File(["x"], "notes.txt", { type: "text/plain" }))).toBe(false);
    expect(isPasteMedia(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBe(false);
  });

  it("gives a pasted screenshot its own name", () => {
    const f = namePasted(new File(["x"], "image.png", { type: "image/png" }), when);
    expect(f.name).toBe("Pasted image 2026-12-16 09.05.07.png");
    expect(f.type).toBe("image/png");
    const kept = new File(["x"], "holiday.jpg", { type: "image/jpeg" });
    expect(namePasted(kept, when)).toBe(kept);
  });

  it("reads files from the list or from the items", () => {
    const shot = new File(["x"], "image.png", { type: "image/png" });
    const text = new File(["x"], "a.txt", { type: "text/plain" });
    expect(pastedFiles(transfer([shot, text]), when).map((f) => f.name)).toEqual(["Pasted image 2026-12-16 09.05.07.png"]);
    expect(pastedFiles(transfer([shot], true), when)).toHaveLength(1);
    expect(pastedFiles(null)).toEqual([]);
    expect(pastedFiles(transfer([]))).toEqual([]);
  });
});
