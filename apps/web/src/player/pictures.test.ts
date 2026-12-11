import { describe, expect, it } from "vitest";
import { containRect } from "./pictures";

describe("still pictures in the frame", () => {
  it("fit whole and centred, keeping their shape", () => {
    expect(containRect(800, 600, 1920, 1080)).toEqual([240, 0, 1440, 1080]);
    expect(containRect(1000, 100, 1920, 1080)).toEqual([0, 444, 1920, 192]);
    expect(containRect(1920, 1080, 1920, 1080)).toEqual([0, 0, 1920, 1080]);
  });
});
