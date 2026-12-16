import { describe, expect, it } from "vitest";
import { COMMANDS } from "../shell/commands";
import { canCopyPicture, copyFrame } from "./frame-still";

describe("copy frame", () => {
  it("is in the command palette as Ctrl+Shift+C", () => {
    expect(COMMANDS.find((c) => c.id === "copy-frame")?.keys).toBe("Ctrl+Shift+C");
  });
  it("does nothing without a project, and knows when pictures cannot be copied", async () => {
    expect(typeof canCopyPicture()).toBe("boolean");
    expect(await copyFrame()).toBe(false);
  });
});
