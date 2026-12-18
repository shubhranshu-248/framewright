import { SHAPE_NAMES, SHAPE_SIZE, type FrameShape } from "./shape";
import type { ProjectSettings } from "@framewright/engine-wasm";
import { create } from "zustand";
import { MemoryDir, OpfsDir, type Dir } from "@framewright/storage";
import { FIRST_PROJECT, projectId, switchProject, useProject } from "./project";
import { captureProjectThumbSoon, forgetProjectThumb } from "./project-thumbs";
import { count } from "../platform/usage";

/**
 * Several projects and project templates. Each project autosaves into its
 * own folder (see project.ts); this keeps the list of them (name and when
 * last opened) and the saved templates. A template is a whole project kept
 * aside: "New from template" starts a project as a copy of it, and its
 * clips whose files are not on this machine stay as placeholders to swap.
 */

export interface ProjectEntry {
  id: string;
  name: string;
  /** Epoch ms. */
  openedAt: number;
}

export interface TemplateEntry {
  id: string;
  name: string;
  savedAt: number;
}

const PROJECTS_KEY = "fw.projects";
const TEMPLATES_KEY = "fw.templates";
/** Extension of a saved project file. */
export const PROJECT_EXT = ".framewright";

function readList<T>(key: string): T[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(key) ?? "[]");
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, list: T[]): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full or private mode: the list is only a convenience */
  }
}

/** The project list and templates as the dialog shows them. */
export const useProjects = create<{ projects: ProjectEntry[]; templates: TemplateEntry[] }>(() => ({ projects: [], templates: [] }));

/** Most recent first; the open project carries its current name. */
export function sortedProjects(list: readonly ProjectEntry[], openId: string, openName: string | null, now: number): ProjectEntry[] {
  const byId = new Map(list.map((p) => [p.id, p]));
  if (openName !== null) byId.set(openId, { id: openId, name: openName, openedAt: Math.max(now, byId.get(openId)?.openedAt ?? 0) });
  return [...byId.values()].sort((a, b) => b.openedAt - a.openedAt);
}

/** Bring the stored list up to date with the open project and publish it. */
export function refreshProjects(now = Date.now()): void {
  const name = useProject.getState().session?.view().name ?? null;
  const projects = sortedProjects(readList<ProjectEntry>(PROJECTS_KEY), projectId(), name, now);
  writeList(PROJECTS_KEY, projects);
  useProjects.setState({ projects, templates: readList<TemplateEntry>(TEMPLATES_KEY).sort((a, b) => b.savedAt - a.savedAt) });
}

function newId(prefix: string): string {
  const rnd = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rnd}`;
}

async function openAs(id: string, seed: Uint8Array | ({ name: string } & Partial<ProjectSettings>) | undefined, notice: string): Promise<void> {
  refreshProjects();
  count("projects_opened");
  // Keep a picture of the project being left for the Projects list.
  if (useProject.getState().session && id !== projectId()) await captureProjectThumbSoon();
  await switchProject(id, seed, notice);
  refreshProjects();
}

/** Start an empty project (the open one is saved and stays in the list). */
export async function newProject(shape: FrameShape = "16:9"): Promise<void> {
  refreshProjects();
  await openAs(newId("p"), { name: freeName(useProjects.getState().projects.map((p) => p.name)), ...SHAPE_SIZE[shape] }, `New ${SHAPE_NAMES[shape]} project`);
}

/** "Untitled project", or the first "Untitled project N" not in use. */
export function freeName(taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  if (!used.has("untitled project")) return "Untitled project";
  for (let n = 2; ; n++) if (!used.has(`untitled project ${n}`)) return `Untitled project ${n}`;
}

/** Open a project from the list. */
export async function openProject(id: string): Promise<void> {
  if (id === projectId()) return;
  const name = useProjects.getState().projects.find((p) => p.id === id)?.name ?? "project";
  try {
    await openAs(id, undefined, `Opened ${name}`);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * Open a saved .framewright file, or a ZIP made by "Save with media", as a
 * new project in the list. A ZIP's media files are added to the new
 * project, so its clips play straight away.
 */
export async function openProjectFile(file: Blob & { name?: string }): Promise<void> {
  const label = file.name ?? "project file";
  try {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const { isZip, unpack } = await import("./package");
    if (isZip(head)) {
      const { project, files } = await unpack(file, PROJECT_EXT);
      await openAs(newId("p"), project, `Opened ${label}`);
      if (files.length === 0) return;
      const { importFiles } = await import("./import");
      const out = await importFiles(files);
      const failed = out.failed.length ? `; could not read ${out.failed.map((f) => f.name).join(", ")}` : "";
      useProject.setState({ notice: `Opened ${label} with ${files.length} media file${files.length === 1 ? "" : "s"}${failed}` });
      return;
    }
    await openAs(newId("p"), new Uint8Array(await file.arrayBuffer()), `Opened ${label}`);
  } catch (e) {
    useProject.setState({ notice: `That file is not a Framewright project (${e instanceof Error ? e.message : String(e)})` });
  }
}

/** Download the open project and its media as one ZIP. */
export async function saveProjectWithMedia(): Promise<void> {
  const session = useProject.getState().session;
  if (!session) return;
  const { packProject } = await import("./package");
  const name = projectFileName(session.view().name);
  useProject.setState({ notice: "Packing the project and its media…" });
  const res = await packProject(name, (done, total) => useProject.setState({ notice: `Packing media ${done} of ${total}…` }));
  if (!res) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(res.zip);
  a.download = name.slice(0, -PROJECT_EXT.length) + ".zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  const left = res.missing.length ? `; left out (file not open): ${res.missing.join(", ")}` : "";
  useProject.setState({ notice: `Saved ${a.download} with ${res.packed} media file${res.packed === 1 ? "" : "s"}${left}` });
}

/** A file name for the project: its name, made safe, plus the extension. */
export function projectFileName(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "Untitled project";
  return `${safe}${PROJECT_EXT}`;
}

/** Download the open project as a .framewright file (media stays where it is). */
export function saveProjectCopy(): void {
  const session = useProject.getState().session;
  if (!session) return;
  const blob = new Blob([session.toBytes() as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = projectFileName(session.view().name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

let removeDir: (path: string[]) => Promise<void> = async (path) => {
  if (!(typeof navigator !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage)) return;
  let dir = await navigator.storage.getDirectory();
  for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  await dir.removeEntry(path[path.length - 1]!, { recursive: true });
};

let templatesDir: () => Promise<Dir> = async () =>
  typeof navigator !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage ? OpfsDir.open(["templates"]) : new MemoryDir();

/** Tests: where templates live and how project folders are removed. */
export function setProjectStorage(deps: { templates?: () => Promise<Dir>; removeDir?: (path: string[]) => Promise<void> }): void {
  if (deps.templates) templatesDir = deps.templates;
  if (deps.removeDir) removeDir = deps.removeDir;
}

/** Remove a project that is not open, with its autosaves. */
export async function deleteProject(id: string): Promise<void> {
  if (id === projectId()) {
    useProject.setState({ notice: "Open another project before deleting this one" });
    return;
  }
  await removeDir(["projects", id]).catch(() => {});
  await removeDir(["versions", id]).catch(() => {});
  forgetProjectThumb(id);
  writeList(
    PROJECTS_KEY,
    readList<ProjectEntry>(PROJECTS_KEY).filter((p) => p.id !== id),
  );
  refreshProjects();
}

/** Keep the open project as a template named `name`. */
export async function saveAsTemplate(name: string): Promise<void> {
  const session = useProject.getState().session;
  const n = name.trim();
  if (!session || !n) return;
  const id = newId("t");
  await (await templatesDir()).write(`${id}.fwbin`, session.toBytes());
  writeList(TEMPLATES_KEY, [...readList<TemplateEntry>(TEMPLATES_KEY), { id, name: n, savedAt: Date.now() }]);
  refreshProjects();
  useProject.setState({ notice: `Saved template "${n}"` });
}

/** Start a new project as a copy of a template. */
export async function newFromTemplate(id: string): Promise<void> {
  const t = readList<TemplateEntry>(TEMPLATES_KEY).find((x) => x.id === id);
  const bytes = t ? await (await templatesDir()).read(`${id}.fwbin`) : null;
  if (!t || !bytes) {
    useProject.setState({ notice: "That template is gone" });
    return;
  }
  await openAs(newId("p"), bytes, `New project from "${t.name}"`);
}

/** Open a copy of the open project as a new project in the list. */
export async function openCopy(notice: string): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session) return false;
  await openAs(newId("p"), session.toBytes(), notice);
  return useProject.getState().session !== session;
}

export async function deleteTemplate(id: string): Promise<void> {
  await (await templatesDir()).remove(`${id}.fwbin`);
  writeList(
    TEMPLATES_KEY,
    readList<TemplateEntry>(TEMPLATES_KEY).filter((t) => t.id !== id),
  );
  refreshProjects();
}

export { FIRST_PROJECT };
