import { useCallback, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { PAGES, preloadPage, type PageId } from "../pages/registry";
import { useView } from "../state/view";
import { markSwitchStart } from "../perf/switch-timer";
import markUrl from "./mark.svg";
import { useShortcutsHelp } from "./ShortcutsHelp";
import { useProjectView } from "../state/project";
import { useProjectSettings } from "./ProjectSettings";
import { useProjectsDialog } from "./Projects";

export function goToPage(page: PageId, startedAt?: number): void {
  const view = useView.getState();
  if (view.page === page) return;
  markSwitchStart(page, startedAt);
  view.show(page);
}

export function TopBar() {
  const page = useView((s) => s.page);
  const mode = useView((s) => s.mode);
  const setMode = useView((s) => s.setMode);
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
        <img className="topbar__mark" src={markUrl} alt="Framewright" />
        <button type="button" className="topbar__name" title="Project settings" onClick={() => useProjectSettings.getState().set(true)}>
          {projectName}
        </button>
        <span className="topbar__saved">Saved</span>
        <button type="button" className="btn topbar__projects" title="Projects: new, open, save a copy, templates" onClick={() => useProjectsDialog.getState().set(true)}>
          Projects
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Pages" onKeyDown={onKeyDown}>
        {PAGES.map((p) => {
          const selected = p.id === page;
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
              {p.label}
              <span className="tab__key" aria-hidden="true">
                ⇧{p.key}
              </span>
            </button>
          );
        })}
      </div>

      <div className="topbar__actions">
        <div className="mode" role="group" aria-label="Editing mode">
          <button type="button" aria-pressed={mode === "quick"} onClick={() => setMode("quick")}>
            Quick
          </button>
          <button type="button" aria-pressed={mode === "pro"} onClick={() => setMode("pro")}>
            Pro
          </button>
        </div>
        <button type="button" className="btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => useShortcutsHelp.getState().set(true)}>
          ?
        </button>
        <button type="button" className="btn-accent" onPointerDown={(e) => e.button === 0 && goToPage("deliver", e.timeStamp)}>
          Export
        </button>
      </div>
    </header>
  );
}
