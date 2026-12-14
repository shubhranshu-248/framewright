import { describe, expect, it } from "vitest";
import { yieldToPage } from "./yield";

describe("yieldToPage", () => {
  it("lets queued work run before it resolves", async () => {
    const seen: string[] = [];
    const ch = new MessageChannel();
    ch.port1.onmessage = () => seen.push("queued");
    ch.port2.postMessage(null);
    await yieldToPage();
    seen.push("after");
    ch.port1.close();
    expect(seen).toEqual(["queued", "after"]);
  });
});
