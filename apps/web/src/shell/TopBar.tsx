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
        <img className="topbar__mark" src={markUrl} alt="Framewright" />
        <button type="button" className="topbar__name" title="Project settings" onClick={() => useProjectSettings.getState().set(true)}>
          {projectName}
        </button>
        <SaveBadge />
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
        <button type="button" className="btn" title="Search every command (Ctrl+K)" aria-label="Commands" onClick={() => usePalette.getState().set(true)}>
          ⌕ Ctrl+K
        </button>
        <button type="button" className="btn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => useShortcutsHelp.getState().set(true)}>
          ?
        </button>
        <button
          type="button"
          className="btn-accent"
          title="Go to Deliver to export"
          onPointerDown={(e) => e.button === 0 && goToPage("deliver", e.timeStamp)}
          onClick={(e) => {
            // Keyboard (Enter, Space): pointer presses already went on pointer down.
            if (e.detail === 0) goToPage("deliver");
          }}
        >
          Export…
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
