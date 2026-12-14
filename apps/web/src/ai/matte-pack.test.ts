import { describe, expect, it } from "vitest";
import { cutoutPoint, packName } from "./matte-pack";

describe("picked object packs", () => {
  it("names each picked object's pack after where it was picked", () => {
    expect(packName("fp", "object", "699,398,729120000")).toBe("fp.object.699-398-729120000");
    expect(packName("fp", "people", "699,398,1")).toBe("fp.people");
  });

  it("reads the picked point back as fractions and media seconds", () => {
    expect(cutoutPoint("500,250,1411200000")).toEqual({ x: 0.5, y: 0.25, at: 2 });
    expect(cutoutPoint("junk")).toBeNull();
    expect(cutoutPoint(undefined)).toBeNull();
  });
});
