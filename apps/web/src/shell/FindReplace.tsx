import { useEffect, useMemo, useRef, useState } from "react";
import { useProject, useProjectView } from "../state/project";
import { useSelection } from "../state/selection";
import { player } from "../player/playback-store";
import { replacements, titleMatches, useFindReplace, type FindOptions } from "../state/find-replace";
import "../styles/find-replace.css";

/** Ctrl+H: find and replace text in every title and caption on the timeline. */
export function FindReplace() {
  const open = useFindReplace((s) => s.open);
  const live = useProjectView();
  const view = open ? live : null;
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [opts, setOpts] = useState<FindOptions>({ matchCase: false, wholeWord: false });
  const dialog = useRef<HTMLDialogElement>(null);
  const findBox = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => (view ? titleMatches(view, find, opts) : []), [view, find, opts]);
  const total = matches.reduce((n, m) => n + m.count, 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "h") return;
      e.preventDefault();
      useFindReplace.getState().set(!useFindReplace.getState().open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.show?.();
      requestAnimationFrame(() => findBox.current?.select());
    }
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => useFindReplace.getState().set(false);
  const replaceAll = () => {
    const { session } = useProject.getState();
    const v = session?.view();
    if (!session || !v) return;
    const list = replacements(v, find, replace, opts);
    if (list.length === 0) return;
    try {
      session.setTitles(list, "Replace text");
      useProject.setState({ notice: `Replaced ${total} ${total === 1 ? "time" : "times"} in ${list.length} ${list.length === 1 ? "title" : "titles"}` });
    } catch (e) {
      useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const goTo = (clipId: string, start: number) => {
    useSelection.getState().select(clipId);
    void player()?.seek(start);
  };

  return (
    <dialog
      ref={dialog}
      className="find"
      aria-label="Find and replace in titles"
      data-keycapture
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="find__head">
        <strong>Find and replace in titles and captions</strong>
        <button type="button" className="find__close" aria-label="Close find and replace" onClick={close}>
          ×
        </button>
      </div>
      <label className="find__row">
        <span>Find</span>
        <input ref={findBox} aria-label="Find text" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Word or phrase" />
      </label>
      <label className="find__row">
        <span>Replace with</span>
        <input
          aria-label="Replace with"
          value={replace}
          onChange={(e) => setReplace(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") replaceAll();
          }}
        />
      </label>
      <div className="find__row find__opts">
        <label>
          <input type="checkbox" checked={opts.matchCase} onChange={(e) => setOpts({ ...opts, matchCase: e.target.checked })} /> Match case
        </label>
        <label>
          <input type="checkbox" checked={opts.wholeWord} onChange={(e) => setOpts({ ...opts, wholeWord: e.target.checked })} /> Whole words
        </label>
        <button type="button" className="btn" disabled={total === 0} onClick={replaceAll}>
          Replace all
        </button>
      </div>
      <p className="find__count" role="status">
        {find ? (total ? `${total} found in ${matches.length} ${matches.length === 1 ? "title" : "titles"}` : "Not found in any title") : "Type what to look for"}
      </p>
      <ul className="find__list" aria-label="Titles with a match">
        {matches.slice(0, 200).map((m) => (
          <li key={m.clipId}>
            <button type="button" onClick={() => goTo(m.clipId, m.start)} title="Go to this title">
              <span className="timecode">{fmt(m.start)}</span> {m.text.length > 80 ? `${m.text.slice(0, 80)}…` : m.text}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}

function fmt(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}
