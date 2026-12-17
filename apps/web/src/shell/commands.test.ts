import { describe, expect, it } from "vitest";
import { COMMANDS, searchCommands } from "./commands";
import { eventFor } from "./keymap";

describe("command palette", () => {
  it("lists everything when nothing is typed", () => {
    expect(searchCommands("")).toHaveLength(COMMANDS.length);
  });

  it("finds commands by their words and by other names", () => {
    expect(searchCommands("split")[0]!.id).toBe("split");
    expect(searchCommands("razor")[0]!.id).toBe("split");
    expect(searchCommands("transition")[0]!.id).toBe("dissolve");
    expect(searchCommands("crossfade").map((c) => c.id).slice(0, 2).sort()).toEqual(["audio-crossfade", "dissolve"]);
    expect(searchCommands("go deliver")[0]!.id).toBe("page-deliver");
    expect(searchCommands("next marker")[0]!.id).toBe("next-marker");
  });

  it("puts a label that starts with the word first", () => {
    const ids = searchCommands("undo").map((c) => c.id);
    expect(ids[0]).toBe("undo");
  });

  it("finds nothing for nonsense", () => {
    expect(searchCommands("zzqx")).toEqual([]);
  });

  it("has unique ids and a key or page for every command", () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    for (const c of COMMANDS) expect(c.keys || c.page).toBeTruthy();
  });

  it("presses Space with the code the play key listens for", () => {
    expect(eventFor("Space")).toMatchObject({ key: " ", code: "Space" });
  });
});
