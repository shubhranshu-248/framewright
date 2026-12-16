import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, factoryFrom } from "@framewright/engine-wasm";
import { MemoryDir } from "@framewright/storage";
import { closeProject, startProject, useProject } from "./project";
import { MAX_VERSIONS, deleteVersion, keepNewest, nextVersionName, refreshVersions, restoreVersion, saveVersion, setVersionStorage, useVersions } from "./versions";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);
const projectDirs = new Map<string, MemoryDir>();
const versionDirs = new Map<string, MemoryDir>();

function session() {
  const s = useProject.getState().session;
  if (!s) throw new Error("no session");
  return s;
}

function clipCount(): number {
  return session()
    .view()
    .tracks.reduce((n, t) => n + t.clips.length, 0);
}

beforeEach(async () => {
  localStorage.clear();
  projectDirs.clear();
  versionDirs.clear();
  setVersionStorage(async (id) => {
    if (!versionDirs.has(id)) versionDirs.set(id, new MemoryDir());
    return versionDirs.get(id)!;
  });
  await startProject({
    loadFactory: async () => factory,
    openDir: async (id) => {
      if (!projectDirs.has(id)) projectDirs.set(id, new MemoryDir());
      return projectDirs.get(id)!;
    },
    autosaveMs: 5,
  });
});

afterEach(async () => {
  await closeProject();
});

const media = { name: "beach.mp4", fingerprint: "v1:01", duration: 4 * S, hasVideo: true, hasAudio: true };

function addClip(): void {
  const s = session();
  s.appendToTimeline(s.view().media[0]?.id ?? s.addMedia(media));
}

describe("versions", () => {
  it("names versions in order and keeps the newest", () => {
    expect(nextVersionName([])).toBe("Version 1");
    expect(nextVersionName([{ name: "Version 4" }, { name: "Rough cut" }])).toBe("Version 5");
    expect(nextVersionName([{ name: "Rough cut" }, { name: "Before", auto: true }])).toBe("Version 2");
    const list = Array.from({ length: MAX_VERSIONS + 2 }, (_, i) => ({ id: `v${i}`, name: `V${i}`, savedAt: i, size: 1 }));
    const { kept, gone } = keepNewest(list);
    expect(kept).toHaveLength(MAX_VERSIONS);
    expect(kept[0]!.id).toBe(`v${MAX_VERSIONS + 1}`);
    expect(gone.map((v) => v.id)).toEqual(["v1", "v0"]);
  });

  it("saves, goes back to, and deletes a version", async () => {
    addClip();
    const v1 = await saveVersion("One clip");
    expect(v1?.name).toBe("One clip");
    expect(useProject.getState().notice).toMatch(/Saved "One clip"/);
    addClip();
    addClip();
    expect(clipCount()).toBe(3);

    expect(await restoreVersion(v1!.id)).toBe(true);
    expect(clipCount()).toBe(1);
    expect(useProject.getState().notice).toMatch(/Went back to "One clip"/);
    // The three-clip project was kept first, so the restore can be undone.
    const list = await refreshVersions();
    expect(list.map((v) => v.name)).toEqual(['Before going back to "One clip"', "One clip"]);
    expect(list[0]!.auto).toBe(true);
    expect(await restoreVersion(list[0]!.id)).toBe(true);
    expect(clipCount()).toBe(3);

    await deleteVersion(v1!.id);
    expect(useVersions.getState().list.map((v) => v.name)).not.toContain("One clip");
    expect(await restoreVersion(v1!.id)).toBe(false);
    expect(useProject.getState().notice).toBe("That version is gone");
  });

  it("leaves the project alone when a version is damaged", async () => {
    addClip();
    const v = await saveVersion();
    expect(v?.name).toBe("Version 1");
    await versionDirs.get("current")!.write(`${v!.id}.fwbin`, new Uint8Array([1, 2, 3]));
    addClip();
    expect(await restoreVersion(v!.id)).toBe(false);
    expect(clipCount()).toBe(2);
    expect(useProject.getState().notice).toMatch(/could not be opened/);
  });
});
