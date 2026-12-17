import { useEffect, useMemo, useRef, useState } from "react";
import { useProject, useProjectView } from "../state/project";
import { useSelection } from "../state/selection";
import { player } from "../player/playback-store";
import { timecode } from "../player/resolve";
import { clipIndex, findClips, useFindClip, type FoundClip } from "../state/find-clip";
import "../styles/go-to-time.css";
import "../styles/find-clip.css";

/** Ctrl+Shift+F: find a clip on the timeline by its name, file or title text, and jump to it. */
export function FindClip() {
  const open = useFindClip((s) => s.open);
  const live = useProjectView();
  const view = open ? live : null;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const all = useMemo(() => (view ? clipIndex(view) : []), [view]);
  const found = useMemo(() => findClips(all, query), [all, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== "KeyF") return;
      if (!useProject.getState().session) return;
      e.preventDefault();
      useFindClip.getState().set(!useFindClip.getState().open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setActive(0);
      d.show?.();
      requestAnimationFrame(() => box.current?.select());
    }
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => useFindClip.getState().set(false);
  const go = (c: FoundClip | undefined) => {
    if (!c) return;
    useSelection.getState().select(c.id);
    void player()?.seek(c.start);
    close();
  };
  const tc = (s: number) => (view ? timecode(s, view.fpsNum, view.fpsDen) : "");

  return (
    <dialog
      ref={dialog}
      className="goto findclip"
      aria-label="Find a clip"
      data-keycapture
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setActive((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
        } else if (e.key === "Enter") {
          e.preventDefault();
          go(found[active]);
        }
      }}
    >
      <label className="goto__row">
        <span>Find clip</span>
        <input
          ref={box}
          value={query}
          placeholder="Name, file or title text"
          spellCheck={false}
          role="combobox"
          aria-expanded="true"
          aria-controls="findclip-list"
          aria-activedescendant={found[active] ? `findclip-${found[active].id}` : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
      </label>
      {found.length ? (
        <ul id="findclip-list" className="findclip__list" role="listbox" aria-label="Clips">
          {found.slice(0, 200).map((c, i) => (
            <li
              key={c.id}
              id={`findclip-${c.id}`}
              role="option"
              aria-selected={i === active}
              className="findclip__item"
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                go(c);
              }}
            >
              <span className="findclip__track">{c.track}</span>
              <span className="findclip__label">
                {c.label}
                {c.file ? <span className="findclip__file"> · {c.file}</span> : null}
              </span>
              <span className="findclip__time">{tc(c.start)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="goto__help">{all.length ? "No clip matches." : "The timeline is empty."}</p>
      )}
    </dialog>
  );
}
