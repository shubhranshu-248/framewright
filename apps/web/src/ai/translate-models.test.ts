import { describe, expect, it } from "vitest";
import { mtRoute, mtTargets } from "./translate-models";

describe("translation routes", () => {
  it("uses a direct pair when one exists", () => {
    expect(mtRoute("en", "hi")?.map((s) => s.repo)).toEqual(["Xenova/opus-mt-en-hi"]);
    expect(mtRoute("ja", "en")?.map((s) => s.dir)).toEqual(["opus-mt-ja-en"]);
  });
  it("goes through English when there is no direct pair", () => {
    expect(mtRoute("hi", "es")?.map((s) => s.dir)).toEqual(["opus-mt-hi-en", "opus-mt-en-es"]);
  });
  it("prefers a direct non-English pair", () => {
    expect(mtRoute("fr", "de")?.map((s) => s.dir)).toEqual(["opus-mt-fr-de"]);
  });
  it("has no route to the same language or where a leg is missing", () => {
    expect(mtRoute("en", "en")).toBeNull();
    expect(mtRoute("en", "ja")).toBeNull();
    expect(mtTargets("en")).toContain("hi");
    expect(mtTargets("en")).not.toContain("en");
  });
});
