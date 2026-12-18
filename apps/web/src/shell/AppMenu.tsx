import { useEffect, useRef, useState } from "react";
import { Menu } from "lucide-react";
import { COMMANDS, usePalette, type Command } from "./commands";
import { runCommand } from "./CommandPalette";
import { useProjectsDialog } from "./Projects";
import { useProjectSettings } from "./ProjectSettings";
import { useShortcutsHelp } from "./ShortcutsHelp";
import { useWelcome } from "./Welcome";
import { usePreferences } from "./Preferences";
import { goToPage } from "./TopBar";
import "../styles/app-menu.css";

interface Item {
  label: string;
  keys?: string;
  run: () => void;
}

const byId = new Map(COMMANDS.map((c) => [c.id, c]));
const cmd = (id: string): Item | null => {
  const c: Command | undefined = byId.get(id);
  return c ? { label: c.label, keys: c.keys, run: () => runCommand(c) } : null;
};
const ids = (...list: string[]) => list.map(cmd).filter((x): x is Item => x !== null);

/** The app menu, grouped like an editor's menu bar. Every entry runs an existing command. */
export const MENUS: { name: string; groups: Item[][] }[] = [
  {
    name: "File",
    groups: [
      [
        { label: "Projects: new, open, templates…", run: () => useProjectsDialog.getState().set(true) },
        { label: "Project settings…", run: () => useProjectSettings.getState().set(true) },
        { label: "Preferences…", keys: "Ctrl+,", run: () => usePreferences.getState().set(true) },
      ],
      ids("import"),
      ids("save", "save-version"),
      [{ label: "Export…", keys: "Shift+7", run: () => goToPage("deliver") }, ...ids("copy-frame")],
    ],
  },
  {
    name: "Edit",
    groups: [
      ids("undo", "redo"),
      ids("copy", "paste", "paste-insert", "duplicate"),
      ids("paste-attrs", "remove-attrs"),
      ids("select-all", "select-in-out", "select-forward", "select-backward", "select-same"),
      ids("find-clip", "find-replace", "rename-clip"),
    ],
  },
  {
    name: "Clip",
    groups: [
      ids("split", "join", "clip-duration", "freeze", "repeat-clip"),
      ids("link", "detach", "mute-clip", "enable"),
      ids("fade-in", "fade-out", "dissolve", "audio-crossfade", "soften-cuts"),
      ids("gain-up", "gain-down"),
      ids("nudge-left", "nudge-right", "swap-earlier", "swap-later", "track-up", "track-down"),
      ids("compound", "break-compound"),
    ],
  },
  {
    name: "Mark",
    groups: [
      ids("in", "out", "mark-clip", "clear-in", "clear-out"),
      ids("lift", "extract", "insert-space", "keep-in-out", "keep-ranges"),
      ids("marker", "range-marker", "split-markers", "next-marker", "prev-marker", "beats"),
    ],
  },
  {
    name: "Trim",
    groups: [ids("trim-start", "trim-end", "extend"), ids("roll-earlier", "roll-later"), ids("match")],
  },
  {
    name: "View",
    groups: [
      COMMANDS.filter((c) => c.page).map((c) => ({ label: c.label, keys: c.keys, run: () => runCommand(c) })),
      ids("play", "loop", "fullscreen", "scrub"),
      ids("go-to-time", "next-edit", "prev-edit", "zoom-selection"),
      ids("magnetic", "snapping"),
    ],
  },
  {
    name: "Help",
    groups: [
      [
        { label: "Search every command…", keys: "Ctrl+K", run: () => usePalette.getState().set(true) },
        { label: "Keyboard shortcuts", keys: "?", run: () => useShortcutsHelp.getState().set(true) },
        { label: "Welcome screen", run: () => useWelcome.getState().set(true) },
      ],
      [
        { label: "Check for updates…", run: () => usePreferences.getState().set(true, "updates") },
        { label: "Privacy and reports…", run: () => usePreferences.getState().set(true, "privacy") },
        { label: "About Framewright", run: () => usePreferences.getState().set(true, "about") },
      ],
    ],
  },
];

/**
 * One button that opens the whole menu: menu names down the left, the
 * chosen menu's commands on the right with their keys. Hover or arrow keys
 * move between menus; Esc or a click outside closes it.
 */
export function AppMenu() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>(".appmenu__item")?.focus();
  }, [open, active]);
  const choose = (item: Item) => {
    setOpen(false);
    // Let the menu close first, so a key lands where the person was working.
    requestAnimationFrame(() => item.run());
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>(".appmenu__toggle")?.focus();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowRight" ? 1 : MENUS.length - 1)) % MENUS.length);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...(root.current?.querySelectorAll<HTMLButtonElement>(".appmenu__item") ?? [])];
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1) + items.length) % items.length];
      next?.focus();
    }
    // Keys typed in the menu must not reach the editor's shortcuts.
    e.stopPropagation();
  };
  const menu = MENUS[active]!;
  return (
    <div className="appmenu" ref={root} data-keycapture={open ? "" : undefined} onKeyDown={open ? onKey : undefined}>
      <button
        type="button"
        className="icon-btn appmenu__toggle"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Menu: every command, grouped"
        onClick={() => {
          setActive(0);
          setOpen(!open);
        }}
      >
        <Menu size={18} aria-hidden="true" />
      </button>
      {open ? (
        <div className="appmenu__panel" role="menu" aria-label={menu.name}>
          <ul className="appmenu__names" role="none">
            {MENUS.map((m, i) => (
              <li key={m.name} role="none">
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={i === active}
                  className="appmenu__name"
                  onPointerEnter={() => setActive(i)}
                  onClick={() => setActive(i)}
                >
                  {m.name}
                </button>
              </li>
            ))}
          </ul>
          <div className="appmenu__items" role="group" aria-label={menu.name}>
            {menu.groups.map((g, gi) => (
              <div key={gi} className="appmenu__group" role="none">
                {g.map((item) => (
                  <button key={item.label} type="button" role="menuitem" className="appmenu__item" onClick={() => choose(item)}>
                    <span>{item.label}</span>
                    {item.keys ? <kbd className="kbd">{item.keys}</kbd> : null}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
