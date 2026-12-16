import { describe, expect, it } from "vitest";
import { ZipWriter } from "../export/zip";
import { isZip, packageNames, unpack } from "./package";

describe("project package", () => {
  it("names media files safely and never twice", () => {
    expect(packageNames(["a.mp4", "A.mp4", "a.mp4", "x/y:z.wav", "", "clip"])).toEqual(["a.mp4", "A (2).mp4", "a (3).mp4", "x_y_z.wav", "media", "clip"]);
  });

  it("unpacks the project and its media", async () => {
    const z = new ZipWriter();
    z.add("My cut.framewright", new Uint8Array([1, 2, 3]));
    await z.addBlob("media/a.mp4", new Blob([new Uint8Array([9, 8, 7, 6])]));
    z.add("media/b.wav", new Uint8Array([5]));
    const zip = z.finish();
    expect(isZip(new Uint8Array(await zip.slice(0, 4).arrayBuffer()))).toBe(true);
    const { project, files } = await unpack(zip, ".framewright");
    expect([...project]).toEqual([1, 2, 3]);
    expect(files.map((f) => f.name)).toEqual(["a.mp4", "b.wav"]);
    expect([...new Uint8Array(await files[0]!.arrayBuffer())]).toEqual([9, 8, 7, 6]);
  });

  it("refuses a ZIP with no project file", async () => {
    const z = new ZipWriter();
    z.add("media/a.mp4", new Uint8Array([1]));
    await expect(unpack(z.finish(), ".framewright")).rejects.toThrow(/no \.framewright/);
    expect(isZip(new Uint8Array([1, 2, 3, 4]))).toBe(false);
  });
});
