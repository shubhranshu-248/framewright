import { describe, expect, it } from "vitest";
import { timeLeft } from "./DeliverPage";

describe("timeLeft", () => {
  it("waits for enough progress, then rounds to what a person reads", () => {
    expect(timeLeft(0.01, 10_000)).toBe("");
    expect(timeLeft(0.5, 1_000)).toBe("");
    expect(timeLeft(0.5, 20_000)).toBe(" · about 20 s left");
    expect(timeLeft(0.1, 60_000)).toBe(" · about 9 min left");
    expect(timeLeft(0.05, 600_000)).toBe(" · about 3.2 h left");
  });
});
