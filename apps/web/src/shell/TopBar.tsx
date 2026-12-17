import { useCallback, useRef, type KeyboardEvent, type PointerEvent } from "react";
import "../styles/save-badge.css";
import { PAGES, preloadPage, type PageId } from "../pages/registry";
import { useView } from "../state/view";
import { markSwitchStart } from "../perf/switch-timer";
import markUrl from "./mark.svg";
import { useShortcutsHelp } from "./ShortcutsHelp";
import { saveNow, useProjectView, useSaveState } from "../state/project";
import { useProjectSettings } from "./ProjectSettings";
import { useProjectsDialog } from "./Projects";
import { usePalette } from "./commands";
import { pressKey } from "./keymap";
import { AppMenu } from "./AppMenu";
import { AudioLines, ChevronDown, Film, FolderOpen, Images, Keyboard, Palette, Redo2, Search, Send, Spline, Undo2, Upload, type LucideIcon } from "lucide-react";

const PAGE_ICONS: Record<PageId, LucideIcon> = {
  media: Images,
  edit: Film,
  color: Palette,
  audio: AudioLines,
  motion: Spline,
  deliver: Send,
};

export function goToPage(page: PageId, startedAt?: number): void {
  const view = useView.getState();
  if (view.page === page) return;
  markSwitchStart(page, startedAt);
  view.show(page);
}

export function TopBar() {
  const page = useView((s) => s.page);
  const tabRefs = useRef(new Map<PageId, HTMLButtonElement>());
  const projectName = useProjectView()?.name ?? "Untitled project";

  // Switch on pointer-down, not on click: it saves the 50-150 ms between
  // pressing and releasing the mouse button.
  const onPointerDown = useCallback((e: PointerEvent<HTMLButtonElement>, id: PageId) => {
    if (e.button !== 0) return;
    goToPage(id, e.timeStamp || performance.now());
  }, []);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = PAGES.findIndex((p) => p.id === useView.getState().page);
    const n = PAGES.length;
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : n - 1)) % n;
    const id = PAGES[next]!.id;
    goToPage(id);
    tabRefs.current.get(id)?.focus();
  }, []);

  return (
    <header className="topbar">
      <div className="topbar__project">
        <AppMenu />
        <img className="topbar__mark" src={markUrl} alt="Framewright" />
        <button type="button" className="topbar__name" title="Project settings: name, frame size, frame rate" onClick={() => useProjectSettings.getState().set(true)}>
          <span className="topbar__name-text">{projectName}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <SaveBadge />
        <span className="toolbar__sep" aria-hidden="true" />
        <button type="button" className="btn btn-ghost topbar__projects" title="Projects: new, open, save a copy, templates" onClick={() => useProjectsDialog.getState().set(true)}>
          <FolderOpen size={16} aria-hidden="true" />
          Projects
        </button>
        <span className="toolbar__group topbar__history">
          <button type="button" className="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={() => pressKey("Ctrl+Z")}>
            <Undo2 size={17} aria-hidden="true" />
          </button>
          <button type="button" className="icon-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={() => pressKey("Ctrl+Shift+Z")}>
            <Redo2 size={17} aria-hidden="true" />
          </button>
        </span>
      </div>

      <div className="tabs" role="tablist" aria-label="Pages" onKeyDown={onKeyDown}>
        {PAGES.map((p) => {
          const selected = p.id === page;
          const Icon = PAGE_ICONS[p.id];
          return (
            <button
              key={p.id}
              ref={(el) => {
                if (el) tabRefs.current.set(p.id, el);
                else tabRefs.current.delete(p.id);
              }}
              type="button"
              role="tab"
              id={`tab-${p.id}`}
              aria-selected={selected}
              aria-controls={`page-${p.id}`}
              tabIndex={selected ? 0 : -1}
              className="tab"
              onPointerEnter={() => void preloadPage(p.id)}
              onPointerDown={(e) => onPointerDown(e, p.id)}
              onClick={() => goToPage(p.id)}
              title={`${p.label} (Shift+${p.key})`}
            >
              <Icon className="tab__icon" size={16} aria-hidden="true" />
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="topbar__actions">
        <button type="button" className="topbar__search" title="Search every command (Ctrl+K)" aria-label="Commands" onClick={() => usePalette.getState().set(true)}>
          <Search size={15} aria-hidden="true" />
          <span className="topbar__search-text">Search commands</span>
          <kbd className="kbd">Ctrl K</kbd>
        </button>
        <button type="button" className="icon-btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => useShortcutsHelp.getState().set(true)}>
          <Keyboard size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn-accent topbar__export"
          title="Go to Deliver to export"
          onPointerDown={(e) => e.button === 0 && goToPage("deliver", e.timeStamp)}
          onClick={(e) => {
            // Keyboard (Enter, Space): pointer presses already went on pointer down.
            if (e.detail === 0) goToPage("deliver");
          }}
        >
          <Upload size={16} aria-hidden="true" />
          Export
        </button>
      </div>
    </header>
  );
}

/** Saving…, Saved (with the time on hover), or Not saved with a retry. */
function SaveBadge() {
  const { pending, savedAt, error } = useSaveState();
  if (error)
    return (
      <button type="button" className="topbar__saved topbar__saved--error" title={`The last save failed: ${error}. Click to try again.`} onClick={() => void saveNow()}>
        Not saved · Retry
      </button>
    );
  const at = savedAt ? new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <span className={`topbar__saved${pending ? " topbar__saved--pending" : ""}`} title={at ? `Saved in this browser at ${at}` : "Saved in this browser"}>
      {pending ? "Saving…" : "Saved"}
    </span>
  );
}
