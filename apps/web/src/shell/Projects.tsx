import { SHAPE_NAMES } from "../state/shape";
import "../styles/new-project.css";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { projectId, useProject } from "../state/project";
import {
  PROJECT_EXT,
  deleteProject,
  deleteTemplate,
  newFromTemplate,
  newProject,
  openProject,
  openProjectFile,
  saveProjectWithMedia,
  refreshProjects,
  saveAsTemplate,
  saveProjectCopy,
  useProjects,
} from "../state/projects";
import "../styles/projects.css";
import "../styles/project-thumbs.css";
import { captureProjectThumb, projectThumb, useProjectThumbs } from "../state/project-thumbs";
import { StorageSection } from "./StorageSection";
import { VersionsSection } from "./Versions";
import { ShapeCopySection } from "./ShapeCopy";

export const useProjectsDialog = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

/** The same names the start screen uses, so a shape is called one thing everywhere. */
const NEW_SHAPES = [
  { shape: "16:9", label: "Landscape" },
  { shape: "9:16", label: "Vertical" },
  { shape: "1:1", label: "Square" },
] as const;

export function when(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A project's picture in the list, or an empty frame until it has one. */
export function ProjectThumb({ id }: { id: string }) {
  const src = useProjectThumbs((s) => s.thumbs[id]);
  useEffect(() => {
    // Read the kept picture once; projectThumb fills the store.
    if (!(id in useProjectThumbs.getState().thumbs)) projectThumb(id);
  }, [id]);
  return <span className="projects__thumb" aria-hidden="true">{src ? <img src={src} alt="" /> : null}</span>;
}

/** Projects: start, open, save a copy, recent list and templates. */
export function ProjectsDialog() {
  const open = useProjectsDialog((s) => s.open);
  const setOpen = useProjectsDialog((s) => s.set);
  const { projects, templates } = useProjects();
  const dialog = useRef<HTMLDialogElement>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [tplName, setTplName] = useState("");
  const name = useProject((s) => s.session?.view().name ?? "");

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open) {
      refreshProjects();
      void captureProjectThumb();
      setTplName(name);
    }
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (f: () => Promise<void>, close = true) => {
    setBusy(true);
    void f()
      .then(() => close && setOpen(false))
      .catch((e) => useProject.setState({ notice: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(false));
  };
  const openId = projectId();

  return (
    <dialog ref={dialog} className="help projects" aria-labelledby="projects-title" onClose={() => setOpen(false)}>
      <div className="help__head">
        <h2 id="projects-title">Projects</h2>
        <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
          ×
        </button>
      </div>
      <div className="projects__actions">
        <span className="projects__new" role="group" aria-label="New project">
          <span className="muted">New project:</span>
          {NEW_SHAPES.map(({ shape, label }) => (
            <button key={shape} type="button" className={`btn${shape === "16:9" ? " btn--primary" : ""}`} disabled={busy} title={`New ${SHAPE_NAMES[shape]} project`} onClick={() => run(() => newProject(shape))}>
              <span className={`projects__shape projects__shape--${shape.replace(":", "x")}`} aria-hidden="true" />
              <span className="projects__shape-name">
                {label} <span className="timecode">{shape}</span>
              </span>
            </button>
          ))}
        </span>
        <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
          Open file…
        </button>
        <button type="button" className="btn" disabled={busy} title="Download this project as a file; its media stays where it is" onClick={saveProjectCopy}>
          Save a copy
        </button>
        <button type="button" className="btn" disabled={busy} title="Download this project and every media file it uses as one ZIP, to move it to another computer" onClick={() => run(saveProjectWithMedia, false)}>
          Save with media (.zip)
        </button>
        <input
          ref={file}
          type="file"
          hidden
          accept={`${PROJECT_EXT},.zip`}
          aria-label="Project file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) run(() => openProjectFile(f));
          }}
        />
      </div>

      <VersionsSection open={open} />

      <ShapeCopySection disabled={busy} onStart={(job) => run(job)} />

      <h3>Recent</h3>
      <ul className="projects__list" aria-label="Recent projects">
        {projects.map((p) => (
          <li key={p.id} className={p.id === openId ? "projects__item projects__item--open" : "projects__item"}>
            <button type="button" className="projects__open" disabled={busy || p.id === openId} onClick={() => run(() => openProject(p.id))}>
              <ProjectThumb id={p.id} />
              <span className="projects__name">{p.name}</span>
              <span className="muted timecode">{p.id === openId ? "Open now" : when(p.openedAt)}</span>
            </button>
            {p.id === openId ? null : (
              <button type="button" className="btn btn--ghost" aria-label={`Delete ${p.name}`} title="Delete this project and its autosaves (media files are not touched)" disabled={busy} onClick={() => run(() => deleteProject(p.id), false)}>
                ×
              </button>
            )}
          </li>
        ))}
      </ul>

      <h3>Templates</h3>
      {templates.length ? (
        <ul className="projects__list" aria-label="Templates">
          {templates.map((t) => (
            <li key={t.id} className="projects__item">
              <button type="button" className="projects__open" disabled={busy} title="Start a new project as a copy of this template" onClick={() => run(() => newFromTemplate(t.id))}>
                <span>{t.name}</span>
                <span className="muted timecode">{when(t.savedAt)}</span>
              </button>
              <button type="button" className="btn btn--ghost" aria-label={`Delete template ${t.name}`} disabled={busy} onClick={() => run(() => deleteTemplate(t.id), false)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted projects__hint">Save a project you reuse, such as an intro with titles and music, as a template. New projects made from it start as a copy.</p>
      )}
      <form
        className="projects__save"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveAsTemplate(tplName), false);
        }}
      >
        <input value={tplName} onChange={(e) => setTplName(e.target.value)} aria-label="Template name" placeholder="Template name" maxLength={80} />
        <button type="submit" className="btn" disabled={busy || !tplName.trim()}>
          Save as template
        </button>
      </form>

      <details className="projects__storage" onToggle={(e) => setStorageOpen((e.target as HTMLDetailsElement).open)}>
        <summary>Storage on this device</summary>
        {storageOpen && open ? <StorageSection /> : null}
      </details>
    </dialog>
  );
}
