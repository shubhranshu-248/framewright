import { useEffect, useMemo, useRef, useState } from "react";
import { goToPage } from "./TopBar";
import { pressKey } from "./keymap";
import { searchCommands, usePalette, type Command } from "./commands";
import "../styles/palette.css";

/** Run a command once the palette has closed, so its key lands where the person was working. */
export function runCommand(cmd: Command): void {
  if (cmd.page) {
    goToPage(cmd.page, performance.now());
    return;
  }
  if (cmd.keys) pressKey(cmd.keys);
}

/** Ctrl/Cmd+K (or Ctrl+Shift+P): search every action by name and run it. */
export function CommandPalette() {
  const open = usePalette((s) => s.open);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => searchCommands(query), [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if ((k === "k" && !e.shiftKey) || (k === "p" && e.shiftKey)) {
        e.preventDefault();
        usePalette.getState().set(!usePalette.getState().open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery("");
      setActive(0);
      d.showModal?.();
    }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const run = (cmd: Command | undefined) => {
    if (!cmd) return;
    usePalette.getState().set(false);
    // After the dialog closes, so the key reaches the page, not the dialog.
    requestAnimationFrame(() => runCommand(cmd));
  };

  const closed = () => {
    if (usePalette.getState().open) usePalette.getState().set(false);
  };

  return (
    <dialog ref={dialog} className="palette" aria-label="Commands" data-keycapture onClose={closed}>
      <input
        className="palette__search"
        autoFocus
        aria-label="Search commands"
        placeholder="Type a command, such as split, title, loop…"
        value={query}
        onChange={(e) => {
          // Reset the highlight here, not in an effect on `query`: an effect would add a
          // second update after every key, and fast typing then trips React's update limit.
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(found.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            run(found[active]);
          }
        }}
      />
      <ul ref={list} className="palette__list" role="listbox" aria-label="Matching commands">
        {found.map((cmd, i) => (
          <li
            key={cmd.id}
            role="option"
            data-index={i}
            aria-selected={i === active}
            className="palette__item"
            onMouseMove={() => setActive(i)}
            onClick={() => run(cmd)}
          >
            <span>{cmd.label}</span>
            {cmd.keys ? <kbd>{cmd.keys}</kbd> : null}
          </li>
        ))}
        {found.length === 0 ? <li className="palette__none">No command by that name. Press ? for every shortcut.</li> : null}
      </ul>
    </dialog>
  );
}
