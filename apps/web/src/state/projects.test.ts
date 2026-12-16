import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, factoryFrom } from "@framewright/engine-wasm";
import { MemoryDir } from "@framewright/storage";
import { ZipWriter } from "../export/zip";
import { FIRST_PROJECT, closeProject, projectId, startProject, useProject } from "./project";
import {
  deleteProject,
  freeName,
  newFromTemplate,
  newProject,
  openProject,
  openProjectFile,
  projectFileName,
  refreshProjects,
  saveAsTemplate,
  setProjectStorage,
  sortedProjects,
  useProjects,
} from "./projects";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);

const dirs = new Map<string, MemoryDir>();
const removed: string[][] = [];
const tpl = new MemoryDir();

function session() {
  const s = useProject.getState().session;
  if (!s) throw new Error("no session");
  return s;
}

beforeEach(async () => {
  localStorage.clear();
  dirs.clear();
  setProjectStorage({ templates: async () => tpl, removeDir: async (p) => void removed.push(p) });
  await startProject({
    loadFactory: async () => factory,
    openDir: async (id) => {
      if (!dirs.has(id)) dirs.set(id, new MemoryDir());
      return dirs.get(id)!;
    },
    autosaveMs: 5,
  });
});

afterEach(async () => {
  await closeProject();
});

const media = { name: "beach.mp4", fingerprint: "v1:01", duration: 4 * S, hasVideo: true, hasAudio: true };

describe("projects", () => {
  it("names files safely and lists the newest first with the open one's name", () => {
    expect(projectFileName('My: "cut"/v2')).toBe("My cut v2.framewright");
    expect(projectFileName("  ")).toBe("Untitled project.framewright");
    const list = sortedProjects([{ id: "a", name: "Old", openedAt: 5 }, { id: "b", name: "B", openedAt: 9 }], "a", "Renamed", 20);
    expect(list.map((p) => [p.id, p.name])).toEqual([["a", "Renamed"], ["b", "B"]]);
    expect(freeName(["Beach"])).toBe("Untitled project");
    expect(freeName(["untitled project", "Untitled project 2"])).toBe("Untitled project 3");
  });

  it("starts a new project and goes back to the first one as it was", async () => {
    expect(projectId()).toBe(FIRST_PROJECT);
    session().addMedia(media);
    session().setSettings({ ...session().view(), name: "Beach day" });
    await newProject();
    expect(projectId()).not.toBe(FIRST_PROJECT);
    expect(session().view().media).toHaveLength(0);
    expect(useProjects.getState().projects.map((p) => p.name)).toContain("Beach day");
    await openProject(FIRST_PROJECT);
    expect(session().view().media.map((m) => m.name)).toEqual(["beach.mp4"]);
    expect(localStorage.getItem("fw.lastProject")).toBe(FIRST_PROJECT);
  });

  it("keeps a template and starts new projects as copies of it", async () => {
    session().addMedia(media);
    await saveAsTemplate("Intro");
    expect(useProjects.getState().templates.map((t) => t.name)).toEqual(["Intro"]);
    session().addMedia({ ...media, name: "later.mp4", fingerprint: "v1:02" });
    await newFromTemplate(useProjects.getState().templates[0]!.id);
    expect(projectId()).not.toBe(FIRST_PROJECT);
    expect(session().view().media.map((m) => m.name)).toEqual(["beach.mp4"]);
  });

  it("opens a project file as a new project, and refuses a file that is not one", async () => {
    session().addMedia(media);
    const bytes = session().toBytes();
    await newProject();
    const before = projectId();
    await openProjectFile(new Blob([new Uint8Array([1, 2, 3])]));
    expect(projectId()).toBe(before);
    expect(useProject.getState().notice).toMatch(/not a Framewright project/);
    await openProjectFile(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    expect(projectId()).not.toBe(before);
    expect(session().view().media).toHaveLength(1);
  });

  it("opens a project packed in a ZIP", async () => {
    session().addMedia(media);
    const z = new ZipWriter();
    z.add("Packed.framewright", session().toBytes() as Uint8Array<ArrayBuffer>);
    await newProject();
    const before = projectId();
    await openProjectFile(Object.assign(z.finish(), { name: "Packed.zip" }));
    expect(projectId()).not.toBe(before);
    expect(session().view().media).toHaveLength(1);
    expect(useProject.getState().notice).toMatch(/Opened Packed.zip/);
  });

  it("deletes a closed project but not the open one", async () => {
    await newProject();
    const second = projectId();
    await deleteProject(second);
    expect(useProject.getState().notice).toMatch(/Open another project/);
    await openProject(FIRST_PROJECT);
    refreshProjects();
    await deleteProject(second);
    expect(removed.slice(-2)).toEqual([["projects", second], ["versions", second]]);
    expect(useProjects.getState().projects.map((p) => p.id)).toEqual([FIRST_PROJECT]);
  });
});
