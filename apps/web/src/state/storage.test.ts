import { describe, expect, it } from "vitest";
import { folderBytes } from "./storage";

type Node = { kind: "file"; size: number } | { kind: "directory"; children: Node[] };

function handle(n: Node): FileSystemHandle {
  if (n.kind === "file") return { kind: "file", getFile: async () => ({ size: n.size }) } as unknown as FileSystemHandle;
  return {
    kind: "directory",
    async *values() {
      for (const c of n.children) yield handle(c);
    },
  } as unknown as FileSystemHandle;
}

describe("storage", () => {
  it("adds up the files in nested folders", async () => {
    const tree: Node = { kind: "directory", children: [{ kind: "file", size: 10 }, { kind: "directory", children: [{ kind: "file", size: 5 }, { kind: "directory", children: [] }] }] };
    expect(await folderBytes(handle(tree) as FileSystemDirectoryHandle)).toBe(15);
  });
});
