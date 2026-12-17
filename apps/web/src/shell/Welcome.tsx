import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { FolderOpen, Keyboard, MonitorPlay, RectangleHorizontal, RectangleVertical, Search, Square, Upload, type LucideIcon } from "lucide-react";
import markUrl from "./mark.svg";
import { projectId, useProject } from "../state/project";
import { PROJECT_EXT, openProject, openProjectFile, refreshProjects, useProjects } from "../state/projects";
import { applyShape, shapeOf, type FrameShape } from "../state/shape";
import { IMPORT_EVENT } from "../state/paste-import";
import { ProjectThumb, useProjectsDialog, when } from "./Projects";
import { useShortcutsHelp } from "./ShortcutsHelp";
import { usePalette } from "./commands";
import "../styles/welcome.css";

const KEY = "fw.welcome";

/** Whether the start screen shows when Framewright opens on an empty project. */
export function welcomeAtStart(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}
function setWelcomeAtStart(on: boolean): void {
  try {
    if (on) globalThis.localStorage?.removeItem(KEY);
    else globalThis.localStorage?.setItem(KEY, "off");
  } catch {
    /* private mode */
  }
}

export const useWelcome = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

/** True for a project with no media and nothing on any timeline. */
export function isBlankProject(view: { media: readonly unknown[]; tracks: readonly { clips: readonly unknown[] }[] } | null | undefined): boolean {
  return !!view && view.media.length === 0 && view.tracks.every((t) => t.clips.length === 0);
}

const SHAPES: { shape: FrameShape; label: string; use: string; icon: LucideIcon }[] = [
  { shape: "16:9", label: "Landscape", use: "YouTube, films, slides", icon: RectangleHorizontal },
  { shape: "9:16", label: "Vertical", use: "Shorts, Reels, TikTok", icon: RectangleVertical },
  { shape: "1:1", label: "Square", use: "Feed posts", icon: Square },
];

/**
 * The start screen, as in other editors: pick the frame shape, bring in
 * media, or carry on with a recent project. Shows once when the app opens
 * on a blank project, unless switched off; Help > Welcome screen brings it back.
 */
export function Welcome() {
  const open = useWelcome((s) => s.open);
  const setOpen = useWelcome((s) => s.set);
  const session = useProject((s) => s.session);
  const { projects } = useProjects();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [atStart, setAtStart] = useState(welcomeAtStart);
  const checked = useRef(false);

  // Once, when the first project is ready.
  useEffect(() => {
    if (!session || checked.current) return;
    checked.current = true;
    if (welcomeAtStart() && isBlankProject(session.rootView())) setOpen(true);
  }, [session, setOpen]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open) refreshProjects();
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const view = session?.rootView();
  const current = view ? shapeOf(view.width, view.height) : "16:9";
  const openId = projectId();
  const recent = projects.filter((p) => p.id !== openId).slice(0, 4);
  const fail = (e: unknown) => useProject.setState({ notice: e instanceof Error ? e.message : String(e) });

  return (
    <dialog ref={dialog} className="help welcome" aria-labelledby="welcome-title" onClose={() => setOpen(false)}>
      <header className="welcome__hero">
        <img src={markUrl} alt="" width={40} height={40} />
        <div>
          <h2 id="welcome-title">Welcome to Framewright</h2>
          <p className="welcome__tag">Every frame, exactly where you put it.</p>
        </div>
      </header>

      <section aria-labelledby="welcome-shape">
        <h3 id="welcome-shape">Start a new video</h3>
        <div className="welcome__shapes" role="group" aria-label="Frame shape">
          {SHAPES.map((s) => (
            <button
              key={s.shape}
              type="button"
              className="welcome__shape"
              aria-pressed={s.shape === current}
              onClick={() => {
                if (s.shape !== current) applyShape(s.shape);
                setOpen(false);
              }}
            >
              <s.icon size={28} strokeWidth={1.5} aria-hidden="true" />
              <strong>{s.label}</strong>
              <span className="timecode">{s.shape}</span>
              <span className="welcome__use">{s.use}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="welcome__actions">
        <button
          type="button"
          className="btn btn-accent welcome__import"
          onClick={() => {
            setOpen(false);
            // Inside the click, so the file window is allowed to open.
            window.dispatchEvent(new Event(IMPORT_EVENT));
          }}
        >
          <Upload size={16} aria-hidden="true" />
          Import media
        </button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>
          <FolderOpen size={16} aria-hidden="true" />
          Open a project file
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
            if (f) void openProjectFile(f).then(() => setOpen(false), fail);
          }}
        />
      </div>

      {recent.length ? (
        <section aria-labelledby="welcome-recent">
          <div className="welcome__row-head">
            <h3 id="welcome-recent">Recent projects</h3>
            <button
              type="button"
              className="btn btn-ghost btn--small"
              onClick={() => {
                setOpen(false);
                useProjectsDialog.getState().set(true);
              }}
            >
              All projects
            </button>
          </div>
          <ul className="welcome__recent">
            {recent.map((p) => (
              <li key={p.id}>
                <button type="button" className="welcome__project" onClick={() => void openProject(p.id).then(() => setOpen(false), fail)}>
                  <ProjectThumb id={p.id} />
                  <span className="welcome__project-name">{p.name}</span>
                  <span className="welcome__use timecode">{when(p.openedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="welcome__foot">
        <span className="welcome__links">
          <button
            type="button"
            className="btn btn-ghost btn--small"
            onClick={() => {
              setOpen(false);
              useShortcutsHelp.getState().set(true);
            }}
          >
            <Keyboard size={14} aria-hidden="true" />
            Shortcuts
          </button>
          <button
            type="button"
            className="btn btn-ghost btn--small"
            onClick={() => {
              setOpen(false);
              usePalette.getState().set(true);
            }}
          >
            <Search size={14} aria-hidden="true" />
            Find any command <kbd className="kbd">Ctrl K</kbd>
          </button>
        </span>
        <label className="welcome__check">
          <input
            type="checkbox"
            checked={atStart}
            onChange={(e) => {
              setAtStart(e.target.checked);
              setWelcomeAtStart(e.target.checked);
            }}
          />
          Show at start
        </label>
        <button type="button" className="btn btn-accent" onClick={() => setOpen(false)}>
          <MonitorPlay size={16} aria-hidden="true" />
          Start editing
        </button>
      </footer>
    </dialog>
  );
}
